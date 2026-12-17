// Editor web server, run inside the plugin process. Listens on 127.0.0.1 only. Serves the editor
// page and a small JSON API over the profile store, the icon library, the engine (for previews
// drawn exactly as the dock draws them) and the sim (input event names, learn mode).
const http = require('http');
const fs = require('fs');
const path = require('path');
const { parseName } = require('../icons');
const { sourceKey, keySources } = require('../engine');
const { FONTS, style } = require('../render');
const { parseShortcut, formatShortcut } = require('../keys');
const { DEFAULT_LAYOUT, PRESETS, layoutProblems, keypadSpec } = require('../keypad');
const { validate, codeOf } = require('../profiles');

const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const LEARN_TIMEOUT_MS = 30000;
const LEARN_WINDOW_MS = 1500; // after the first change, keep collecting for this long
const LEARN_READ_MS = 1500; // reading each input event's value before listening
const LEARN_NOISE_MS = 1000; // Learn for events: what fires in the first second is noise
const CATALOG = path.join(__dirname, '..', '..', 'catalog');

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readBody(req, limit = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(new Error('body too large')); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

function createEditorServer({ store, engine, sim, icons, config, look = {}, applyLook = () => {}, keyboard = null, log = () => {} }) {
  // Every icon name in the library for the configured theme, without the theme suffix:
  // { name: 'magneto_off', base: 'magneto', state: 'off' }
  function iconList() {
    const out = [];
    for (const file of icons.files) {
      const p = parseName(file);
      if (!p || p.theme !== icons.theme) continue;
      out.push({ name: p.state ? `${p.base}_${p.state}` : p.base, base: p.base, state: p.state });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  // Waits for input events to change while the user works the cockpit. Everything that changes
  // within LEARN_WINDOW_MS of the first change is returned, so the user can pick the right one
  // when one switch moves several things: [{ name, value, changes }], first change first.
  // A change means a value different from the one read before listening: an event newly
  // subscribed reports its current value once, which is not a move (user report 2026-11-01:
  // the DA62's PROCEDURE_ELEVATOR_TRIM reports 0 right after subscribing and won every Learn).
  async function learn() {
    if (!sim.connected) throw new Error('MSFS is not connected');
    const events = sim.inputs && sim.inputs.size ? [...sim.inputs.keys()] : (await sim.listInputEvents()).map(e => e.name);
    const before = new Map();
    await Promise.all(events.map(async name => {
      try { before.set(name, await sim.getInput(name, LEARN_READ_MS)); } catch (e) { /* unreadable: any report counts */ }
    }));
    const same = (a, b) => a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 1e-6);
    const quiet = new Set(); // first reports equal to the value read before
    return new Promise((resolve, reject) => {
      const seen = new Map();
      let unsub = null;
      let windowTimer = null;
      const finish = () => {
        unsub();
        if (quiet.size) log('learn', { ignored: [...quiet].slice(0, 20), candidates: [...seen.keys()] });
        resolve({ candidates: [...seen.values()] });
      };
      const timer = setTimeout(() => { if (unsub) unsub(); reject(new Error('nothing changed within 30 s')); }, LEARN_TIMEOUT_MS);
      unsub = sim.subscribeInput(events, (name, value) => {
        const last = seen.has(name) ? seen.get(name).value : before.get(name);
        if (before.has(name) && same(value, last)) { if (!seen.has(name)) quiet.add(name); return; }
        const s = seen.get(name) || { name, value, changes: 0 };
        s.value = value;
        s.changes++;
        seen.set(name, s);
        if (windowTimer) return;
        clearTimeout(timer);
        windowTimer = setTimeout(finish, LEARN_WINDOW_MS);
      });
    });
  }

  // Learn for sim (K:) events (user, 2026-11-25): third-party aircraft often work a control by
  // sending a standard event (FUELSYSTEM_PUMP_TOGGLE with the pump number) instead of an input
  // event. Every event of the SDK catalog is watched; for the first second whatever fires is
  // noise (axes, the aircraft's own systems) and ignored, then the first event that fires opens
  // the same window as Learn: [{ name, value (its parameter), changes }], first first.
  async function learnEvents() {
    if (!sim.connected) throw new Error('MSFS is not connected');
    if (!sim.observeEvents) throw new Error('watching events is not available');
    const names = catalog('events').map(e => e.name).filter(n => !/(^|_)AXIS_/.test(n));
    return new Promise((resolve, reject) => {
      const noise = new Set();
      const seen = new Map();
      let listening = false;
      let windowTimer = null;
      let stop = () => {};
      const finish = () => {
        stop();
        if (noise.size) log('learn events', { ignored: [...noise].slice(0, 20), candidates: [...seen.keys()] });
        resolve({ candidates: [...seen.values()] });
      };
      const timer = setTimeout(() => { stop(); reject(new Error('no event within 30 s')); }, LEARN_TIMEOUT_MS);
      stop = sim.observeEvents(names, (name, value, params) => {
        if (!listening) { noise.add(name); return; }
        if (noise.has(name)) return;
        const s = seen.get(name) || { name, value, changes: 0, kind: 'event' };
        // One click can be reported twice (plain and with parameters): keep a real value. All its
        // values too (e.g. 16, 2: a bus and a battery), trailing zeros dropped.
        if (value || !s.value) s.value = value;
        const p = (params || [value]).slice();
        while (p.length && !p[p.length - 1]) p.pop();
        if (p.length > ((s.params || []).length)) s.params = p;
        s.changes++;
        seen.set(name, s);
        if (windowTimer) return;
        clearTimeout(timer);
        windowTimer = setTimeout(finish, LEARN_WINDOW_MS);
      }, message => log('learn events', { error: message }));
      setTimeout(() => { listening = true; }, LEARN_NOISE_MS);
    });
  }

  // One-off reads for previews of sources the dock is not watching, cached for a few seconds.
  const previewCache = new Map(); // sourceKey -> { value, at }
  async function readForPreview(src) {
    const k = sourceKey(src);
    const hit = previewCache.get(k);
    if (hit && Date.now() - hit.at < 3000) return hit.value;
    let value;
    try {
      if (src.input) value = await sim.getInput(src.input, 800);
      else {
        const type = src.unit === 'bool' ? 'bool' : src.unit === 'string' ? 'string' : 'number';
        value = await sim.read({ name: src.var, unit: type === 'string' ? null : src.unit, type }, 800);
        if (typeof value === 'boolean') value = Number(value);
      }
    } catch (e) { value = undefined; }
    previewCache.set(k, { value, at: Date.now() });
    return value;
  }

  function catalog(name) {
    try { return JSON.parse(fs.readFileSync(path.join(CATALOG, `${name}.json`), 'utf8')); } catch (e) { return []; }
  }

  // Current values of the aircraft's input events, read one by one.
  async function inputValues(names) {
    const out = [];
    for (const name of names) {
      let value;
      try { value = await sim.getInput(name, 1500); } catch (e) { value = null; }
      out.push({ name, value });
    }
    return out;
  }

  const routes = [
    ['GET', /^\/api\/state$/, () => ({
      connected: sim.connected,
      aircraft: sim.aircraft,
      activeProfile: engine.profile ? engine.profile.id : null,
      pageIndex: engine.pageIndex,
      profilesDir: store.dir,
      theme: config.theme,
      iconDir: config.iconDir,
      preview: engine.preview ? { profile: engine.preview.profile.id, pageIndex: engine.preview.pageIndex } : null,
    })],
    // Preview mode (user, 2026-11-01): the profile being edited on the dock, siloed from the sim.
    // { profile, pageIndex, values: { page: { slot: value } }, sources }; validated, unsaved is fine.
    ['POST', /^\/api\/preview$/, async (m, req) => {
      const { profile, pageIndex = 0, values = {}, sources = {} } = await readBody(req);
      const { profile: p, skipped } = previewable(profile);
      engine.startPreview({ profile: p, pageIndex, values, sources });
      return { ok: true, skipped };
    }],
    ['PUT', /^\/api\/preview$/, async (m, req) => {
      const { profile, pageIndex, values, sources } = await readBody(req);
      const { profile: p, skipped } = profile ? previewable(profile) : {};
      engine.updatePreview({ profile: p, pageIndex, values, sources });
      return { ok: true, skipped: skipped || [] };
    }],
    ['DELETE', /^\/api\/preview$/, () => { engine.stopPreview(); return { ok: true }; }],
    ['GET', /^\/api\/profiles$/, () => ({ profiles: store.list(), errors: store.load().errors })],
    ['GET', /^\/api\/profiles\/([^/]+)$/, (m) => store.read(decodeURIComponent(m[1]))],
    ['PUT', /^\/api\/profiles\/([^/]+)$/, async (m, req) => {
      store.write(decodeURIComponent(m[1]), await readBody(req));
      return { ok: true };
    }],
    // Save history (user, 2026-12-04): the versions kept, and one of them to open in the editor.
    ['GET', /^\/api\/profiles\/([^/]+)\/history$/, (m) => ({ versions: store.history(decodeURIComponent(m[1])) })],
    ['GET', /^\/api\/profiles\/([^/]+)\/history\/(\d+)$/, (m) => store.readVersion(decodeURIComponent(m[1]), m[2])],
    ['DELETE', /^\/api\/profiles\/([^/]+)$/, (m) => { store.remove(decodeURIComponent(m[1])); return { ok: true }; }],
    ['GET', /^\/api\/icons$/, () => iconList()],
    ['GET', /^\/api\/inputs$/, async () => {
      if (!sim.connected) return { connected: false, inputs: [] };
      if (!sim.inputs || !sim.inputs.size) await sim.listInputEvents();
      return { connected: true, inputs: [...sim.inputs.keys()].sort() };
    }],
    // The same list with current values (takes a few seconds for a big aircraft).
    ['GET', /^\/api\/input-values$/, async () => {
      if (!sim.connected) return { connected: false, inputs: [] };
      if (!sim.inputs || !sim.inputs.size) await sim.listInputEvents();
      return { connected: true, aircraft: sim.aircraft && sim.aircraft.title, inputs: await inputValues([...sim.inputs.keys()].sort()) };
    }],
    ['GET', /^\/api\/catalog\/(simvars|events)$/, (m) => catalog(m[1])],
    // Reads a simvar once, to check it exists and gives sensible values in this aircraft.
    ['POST', /^\/api\/test-var$/, async (m, req) => {
      const { var: name, unit } = await readBody(req);
      if (!sim.connected) throw new Error('MSFS is not connected');
      const type = unit === 'bool' ? 'bool' : unit === 'string' ? 'string' : 'number';
      try {
        return { value: await sim.read({ name, unit: type === 'string' ? null : unit, type }) };
      } catch (e) {
        throw new Error(`no value for ${name} (${unit}): not a simvar this aircraft has, or the wrong unit`);
      }
    }],
    // Sets a simvar now and reads it back after a moment: the sim ignores writes to variables it
    // does not let clients set, or its avionics may put the old value back.
    ['POST', /^\/api\/set-var$/, async (m, req) => {
      const { var: name, unit = 'number', value } = await readBody(req);
      if (!sim.connected) throw new Error('MSFS is not connected');
      sim.setVar({ name, unit }, Number(value));
      await new Promise(r => setTimeout(r, 400));
      let after;
      try { after = await sim.read({ name, unit, type: 'number' }); } catch (e) { after = null; }
      return { value: after, kept: after !== null && Number(after) === Number(value) };
    }],
    // Sends a keyboard shortcut to the sim now (MSFS brought to the front first, unless not wanted).
    ['POST', /^\/api\/send-keys$/, async (m, req) => {
      const { keys, focus = true } = await readBody(req);
      if (!keyboard) throw new Error('keyboard shortcuts are not available');
      const codes = keyboard.tap(keys, { focus });
      return { ok: true, sent: formatShortcut(codes) };
    }],
    ['POST', /^\/api\/parse-keys$/, async (m, req) => {
      const { keys } = await readBody(req);
      return { keys: formatShortcut(parseShortcut(keys)) };
    }],
    ['POST', /^\/api\/send-event$/, async (m, req) => {
      const { event, value = 0 } = await readBody(req);
      if (!sim.connected) throw new Error('MSFS is not connected');
      // A number, or a list of up to five (user, 2026-12-01).
      sim.send({ event, value: Array.isArray(value) ? value.slice(0, 5).map(n => Number(n) || 0) : Number(value) || 0 });
      return { ok: true };
    }],
    ['POST', /^\/api\/test-input$/, async (m, req) => {
      const { name } = await readBody(req);
      return { value: await sim.getInput(name) };
    }],
    // Look: the font and colours of drawn keys.
    ['GET', /^\/api\/settings$/, () => ({ settings: store.readSettings(), fonts: Object.keys(FONTS), measured: look.measured || {}, style })],
    ['PUT', /^\/api\/settings$/, async (m, req) => {
      const s = await readBody(req);
      store.writeSettings(s);
      applyLook(s);
      return { ok: true };
    }],
    // Runs calculator code now (Send now on a "Run code" action), through MobiFlight's module.
    ['POST', /^\/api\/run-code$/, async (m, req) => {
      const { code } = await readBody(req);
      if (!sim.connected) throw new Error('MSFS is not connected');
      if (!sim.runCode) throw new Error('running code is not available');
      const c = codeOf(code);
      if (!c) throw new Error('no code');
      await sim.runCode(c);
      return { ok: true, code: c };
    }],
    ['POST', /^\/api\/learn$/, async (m, req) => { const { kinds } = await readBody(req); return (kinds || []).includes('event') ? learnEvents() : learn(); }],
    // Previews: { keys: { slot: keyDef }, values: { slot: value } } -> { images: { slot: uri } }
    ['POST', /^\/api\/render$/, async (m, req) => {
      const { keys = {}, values = {}, sources = {} } = await readBody(req);
      const parse = v => (v === '' || v === undefined || v === null ? undefined : (isNaN(Number(v)) ? v : Number(v)));
      // Value layers with their own source: live from the dock if watched, else read once.
      const extra = {};
      // Stopwatches are the dock's own: their value is always at hand.
      for (const key of Object.values(keys)) {
        for (const src of keySources(key)) {
          if (src.timer !== undefined) extra[sourceKey(src)] = engine.dockVars.value(src);
          if (src.sim !== undefined) extra[sourceKey(src)] = engine.simStates[src.sim];
        }
      }
      if (sim.connected) {
        for (const key of Object.values(keys)) {
          for (const src of keySources(key).slice(key.read ? 1 : 0)) {
            const k = sourceKey(src);
            if (sources[k] === undefined && extra[k] === undefined && (src.input || src.var)) extra[k] = await readForPreview(src);
          }
        }
      }
      const valueOf = src => parse(sources[sourceKey(src)] ?? extra[sourceKey(src)]);
      const images = {};
      for (const [slot, key] of Object.entries(keys)) {
        const typed = parse(values[slot]);
        const own = typed !== undefined || !key.read ? typed
          : key.read.timer !== undefined ? engine.dockVars.value(key.read)
          : key.read.sim !== undefined ? engine.simStates[key.read.sim] : typed;
        images[slot] = engine.keyImage(key, own, null, valueOf);
      }
      return { images };
    }],
    // The keypad layout, used by every keypad: the saved one, or the built-in one.
    ['GET', /^\/api\/keypad$/, () => {
      const saved = store.readKeypad();
      const keys = saved.keys && Object.keys(saved.keys).length ? saved.keys : DEFAULT_LAYOUT;
      // Locked unless unlocked (user, 2026-12-05: the layout is settled; editing it is put away).
      return { keys, builtIn: keys === DEFAULT_LAYOUT, locked: saved.locked !== false, problems: layoutProblems(keys), presets: PRESETS };
    }],
    // { keys } saves the layout, { reset } goes back to the built-in one, { locked } locks or
    // unlocks editing (the lock is kept with the layout).
    ['PUT', /^\/api\/keypad$/, async (m, req) => {
      const { keys, reset, locked } = await readBody(req);
      const saved = store.readKeypad();
      if (locked !== undefined && keys === undefined && !reset) {
        store.writeKeypad({ ...saved, locked: !!locked });
        return { ok: true, locked: !!locked, problems: [] };
      }
      if (saved.locked !== false) throw new Error('the keypad layout is locked: unlock it first');
      if (reset) store.writeKeypad({ locked: false }); else store.writeKeypad({ keys, locked: false });
      engine.setKeypadLayout(reset ? null : keys);
      return { ok: true, problems: reset ? [] : layoutProblems(keys) };
    }],
    // Tries a keypad's send pathway with typed digits, as ENT would.
    ['POST', /^\/api\/keypad-test$/, async (m, req) => {
      const { keypad, typed } = await readBody(req);
      if (!sim.connected) throw new Error('MSFS is not connected');
      const spec = keypadSpec(keypad);
      return { value: engine.applyKeypad(spec, String(typed || '').replace(/\D/g, '').slice(0, spec.digits)), apply: spec.apply };
    }],
    ['POST', /^\/api\/render-keypad$/, async (m, req) => {
      const { keypad, typed = '', now = '' } = await readBody(req);
      return { images: engine.keypadImages(keypad, typed, now) };
    }],
    ['POST', /^\/api\/announce$/, async (m, req) => { engine.previewAnnouncement(await readBody(req)); return { ok: true, ms: engine.announceAircraftMs }; }],
    ['POST', /^\/api\/render-announcement$/, async (m, req) => ({ images: engine.aircraftSceneImages(await readBody(req)) })],
    // Live values of the page currently on the dock.
    ['GET', /^\/api\/live$/, () => ({
      profile: engine.profile ? engine.profile.id : null, pageIndex: engine.pageIndex, values: engine.liveValues(),
      sources: engine.liveSources(),
    })],
    // Shows a page on the dock, if that profile is the one in use.
    ['POST', /^\/api\/show$/, async (m, req) => {
      const { id, page } = await readBody(req);
      if (!engine.profile || engine.profile.id !== id) throw new Error('that profile is not the one in use on the dock');
      await engine.setPage(page);
      return { ok: true };
    }],
    // Key library: reusable keys and groups of keys.
    ['GET', /^\/api\/library$/, () => store.readLibrary().items],
    ['POST', /^\/api\/library$/, async (m, req) => {
      const item = await readBody(req);
      if (!item.name || !Array.isArray(item.keys) || !item.keys.length) throw new Error('a library item needs a name and keys');
      const lib = store.readLibrary();
      item.id = `user.${Date.now().toString(36)}`;
      for (const k of item.keys) if (k && k.key) delete k.key.fromLibrary;
      item.category = item.category || 'My keys';
      delete item.shipped;
      lib.items.push(item);
      store.writeLibrary(lib);
      return item;
    }],
    ['PATCH', /^\/api\/library\/([^/]+)$/, async (m, req) => {
      const lib = store.readLibrary();
      const item = lib.items.find(i => i.id === decodeURIComponent(m[1]));
      if (!item) throw new Error('no such library item');
      const { name, category, notes, keys } = await readBody(req);
      // keys: the item's keys replaced (Update the original, user 2026-12-05).
      if (keys !== undefined && (!Array.isArray(keys) || !keys.length || !keys.every(k => k && k.key && typeof k.dr === 'number' && typeof k.dc === 'number'))) throw new Error('keys must be a list of { dr, dc, key }');
      if (keys) for (const k of keys) delete k.key.fromLibrary;
      const change = { ...(name !== undefined ? { name } : {}), ...(category !== undefined ? { category } : {}), ...(notes !== undefined ? { notes } : {}), ...(keys !== undefined ? { keys } : {}) };
      Object.assign(item, change);
      // A shipped item is refreshed from the plugin on start; the user's renames and keys stay on top.
      if (item.shipped) item.userEdits = { ...(item.userEdits || {}), ...change };
      store.writeLibrary(lib);
      return item;
    }],
    ['DELETE', /^\/api\/library\/([^/]+)$/, (m) => {
      const lib = store.readLibrary();
      const id = decodeURIComponent(m[1]);
      const item = lib.items.find(i => i.id === id);
      if (!item) throw new Error('no such library item');
      lib.items = lib.items.filter(i => i !== item);
      if (item.shipped && !lib.hiddenShipped.includes(id)) lib.hiddenShipped.push(id);
      store.writeLibrary(lib);
      return { ok: true };
    }],
  ];

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    // Only this PC's browser, through the editor page (review 2026-10-30): any website open in the
    // browser can send requests to localhost. A Host other than localhost is a DNS-rebinding page;
    // a change without the editor's own header is another site's form or fetch (browsers do not
    // let other sites add custom headers without the server's consent, which it never gives).
    const host = String(req.headers.host || '').replace(/:\d+$/, '');
    if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) return send(res, 403, { error: 'editor is for this PC only' });
    if (req.method !== 'GET' && req.headers['x-switchboard'] !== '1') return send(res, 403, { error: 'requests must come from the editor page' });
    try {
      if (url.pathname.startsWith('/icons/')) {
        const name = decodeURIComponent(url.pathname.slice(7)).replace(/\.png$/, '');
        const file = /^[A-Za-z0-9_-]+$/.test(name) && icons.resolve(name, null);
        return file ? send(res, 200, icons.read(file), 'image/png') : send(res, 404, { error: 'no such icon' });
      }
      for (const [method, re, handler] of routes) {
        const m = url.pathname.match(re);
        if (m && req.method === method) return send(res, 200, await handler(m, req));
      }
      if (req.method === 'GET') {
        const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
        if (/^[a-z0-9-]+\.(html|js|css)$/.test(file) && fs.existsSync(path.join(PUBLIC, file))) {
          return send(res, 200, fs.readFileSync(path.join(PUBLIC, file)), TYPES[path.extname(file)]);
        }
      }
      send(res, 404, { error: 'not found' });
    } catch (e) {
      log('editor request failed', { url: req.url, error: e.message });
      send(res, 400, { error: e.message });
    }
  });

  return {
    listen(port) {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', () => resolve(server.address().port));
      });
    },
    close() { server.close(); },
  };
}

// A profile being edited, made safe to preview: keys that are not finished yet (they would not
// save either) are left off the dock instead of refusing the whole preview. Returns the keys left
// off as "page N, key S: why".
function previewable(profile) {
  if (!profile || !Array.isArray(profile.pages) || !profile.pages.length) throw new Error('nothing to preview');
  const skipped = [];
  const pages = profile.pages.map((pg, i) => {
    const keys = {};
    for (const [slot, key] of Object.entries((pg && pg.keys) || {})) {
      try {
        validate({ id: 'preview', fallback: true, pages: [{ keys: { [slot]: key } }] }, 'preview');
        keys[slot] = key;
      } catch (e) {
        skipped.push(`page ${i + 1}, key ${slot}: ${e.message.replace(/^preview: page 1 slot \d+: /, '')}`);
      }
    }
    return { ...pg, keys };
  });
  return { profile: validate({ ...profile, id: profile.id || 'preview', fallback: true, pages }, 'preview'), skipped };
}

module.exports = { createEditorServer };
