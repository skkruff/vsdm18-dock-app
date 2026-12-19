// Profile engine against a fake sim and a recording display, using the real profiles.
const assert = require('assert');
const path = require('path');
const pluginDir = path.join(__dirname, '..', 'plugin', 'com.m18switchboard.msfs.sdPlugin');
const { ProfileEngine, formatValue } = require(path.join(pluginDir, 'plugin', 'engine'));
const { loadProfiles } = require(path.join(pluginDir, 'plugin', 'profiles'));
const { Renderer } = require(path.join(pluginDir, 'plugin', 'render'));

const { FakeSim } = require('./fake-sim');

const C172 = { title: 'C172SP G1000 Passengers', atcModel: 'ATCCOM.AC_MODEL C172.0.text',
  path: 'SimObjects\\Airplanes\\asobo_c172sp_g1000\\presets\\asobo\\c172sp_avionics_passengers\\config\\aircraft.CFG' };
const CARAVAN = { title: 'Black Square Caravan', atcModel: 'ATCCOM.AC_MODEL C208.0.text',
  path: 'SimObjects\\Airplanes\\bksq-aircraft-caravanprocargopod\\aircraft.CFG' };

const tick = () => new Promise(r => setTimeout(r, 5));
const text = uri => decodeURIComponent(uri);

(async () => {
  // The shipped profiles must load; the tests below run on fixed copies in test/fixtures, so
  // improving a shipped profile never breaks them.
  assert.deepStrictEqual(loadProfiles(path.join(pluginDir, 'profiles')).errors, [], 'shipped profiles validate');
  const { profiles, errors } = loadProfiles(path.join(__dirname, 'fixtures', 'profiles'));
  assert.deepStrictEqual(errors, [], 'fixture profiles validate');
  assert.deepStrictEqual(profiles.map(p => p.id), ['c172-g1000', 'generic'], 'fallback last');

  const sim = new FakeSim({
    ELECTRICAL_BATTERY_STBY_2: 1, ELECTRICAL_ALTERNATOR_1: 0, ELECTRICAL_BATTERY_1: 0,
    ELECTRICAL_LINE_BUS_1_TO_AVIONICS_BUS_1: 0, ELECTRICAL_LINE_BUS_2_TO_AVIONICS_BUS_2: 0,
    LIGHTING_BEACON_1: 0, LIGHTING_LANDING_1: 0, LIGHTING_TAXI_1: 0, LIGHTING_NAV_0: 0, LIGHTING_STROBE_0: 0,
    FUEL_PUMP_1: 0, ENGINE_MAGNETO_1: 3, DEICE_PITOT_1: 0, FUEL_SELECTOR_1: 1,
  });
  const images = new Map();
  const history = []; // every image drawn: [slot, decoded svg]
  const alerts = [];
  const display = {
    image: (s, u) => { images.set(s, u); history.push([s, decodeURIComponent(u)]); },
    title: () => {}, alert: s => alerts.push(s),
  };
  const engine = new ProfileEngine({ redrawMs: 0, sim, display, profiles, renderer: new Renderer(null), announceMs: 1, announceAircraftMs: 1 });
  // Scenes span the panel: text is centred on the 864-wide canvas (5 keys + 4 gaps).
  // Each key carries only its own row of a panel-wide text, so look across all keys.
  const announced = name => history.some(([, svg]) => svg.includes(`aria-label="${name}"`) && svg.includes('id="scene"'));
  const sceneCount = name => history.filter(([, svg]) => svg.includes(`aria-label="${name}"`) && svg.includes('id="scene"')).length;
  engine.start();

  // Not connected: status message in the centre, other keys dark.
  // Not connected: one message across the whole panel; each key holds its piece of it.
  assert.match(text(images.get(12)), /NOT CONNECTED/, 'bottom row carries the second line');
  assert.match(text(images.get(2)), /MSFS/, 'top row the first');
  assert.doesNotMatch(text(images.get(7)), /aria-label/, 'middle row has no text (logo only)');
  assert.match(text(images.get(0)), /viewBox="0 0 144 144"/);
  assert.match(text(images.get(7)), /viewBox="360 180 144 144"/, 'centre key cut from the panel, gaps included');

  sim.emit('connected');
  assert.match(text(images.get(7)), /viewBox/);
  assert.ok(history.some(([, svg]) => svg.includes('aria-label="LOADING"')), 'connected, no aircraft yet: loading');
  const mark = history.length;
  sim.emit('aircraft', C172);
  await tick();
  assert.strictEqual(engine.profile.id, 'c172-g1000');
  assert.strictEqual(engine.page.name, 'Main');
  assert.ok(announced('C172') && announced('G1000'), 'aircraft announced across the panel');
  assert.ok(!history.slice(mark).some(([, svg]) => svg.includes('LOADING')), 'no loading flash: the aircraft scene covers the wait');
  assert.strictEqual(sceneCount('Main'), 0, 'main page not announced on aircraft load');
  await new Promise(r => setTimeout(r, 30));
  assert.doesNotMatch(text(images.get(2)), /id="scene"/, 'announcement over, keys back');

  // Keys show the sim's state.
  assert.match(text(images.get(2)), /BAT/);
  assert.match(text(images.get(2)), /#f0204c/, 'battery off: red bar');
  assert.match(text(images.get(0)), /OFF/, 'standby battery shows its position');
  assert.match(text(images.get(12)), /BOTH/, 'magneto readout');

  // Pressing sends a command but does not change the key; the sim's report does.
  const before = images.get(2);
  engine.keyDown(2);
  assert.deepStrictEqual(sim.sets.pop(), ['ELECTRICAL_BATTERY_1', 1]);
  assert.strictEqual(images.get(2), before, 'icon follows sim, not the press');
  sim.input('ELECTRICAL_BATTERY_1', 1);
  assert.match(text(images.get(2)), /#b8f01c/, 'battery on: green bar');
  engine.keyDown(2);
  assert.deepStrictEqual(sim.sets.pop(), ['ELECTRICAL_BATTERY_1', 0]);

  engine.keyDown(0);
  assert.deepStrictEqual(sim.sets.pop(), ['ELECTRICAL_BATTERY_STBY_2', 0], 'standby battery OFF -> ARM');

  // Magnetos: ▶ stops at BOTH, ◀ steps down, START holds and springs back.
  engine.keyDown(13);
  assert.strictEqual(sim.sets.length, 0, 'MAG ▶ does nothing at BOTH');
  engine.keyDown(11);
  assert.deepStrictEqual(sim.sets.pop(), ['ENGINE_MAGNETO_1', 2]);
  sim.input('ENGINE_MAGNETO_1', 0);
  engine.keyDown(11);
  assert.strictEqual(sim.sets.length, 0, 'MAG ◀ does nothing at OFF');
  assert.match(text(images.get(12)), /OFF/);
  sim.input('ENGINE_MAGNETO_1', 3);
  engine.keyDown(14);
  assert.deepStrictEqual(sim.sets.pop(), ['ENGINE_MAGNETO_1', 4]);
  await new Promise(r => setTimeout(r, 600));
  assert.ok(sim.sets.length >= 2, 'START re-sent while held');
  assert.ok(sim.sets.every(s => s[0] === 'ENGINE_MAGNETO_1' && s[1] === 4));
  sim.sets.length = 0;
  sim.input('ENGINE_MAGNETO_1', 4);
  assert.match(text(images.get(14)), /#b8f01c/, 'START lit while cranking');
  assert.match(text(images.get(12)), /START/);
  engine.keyUp(14);
  assert.deepStrictEqual(sim.sets.pop(), ['ENGINE_MAGNETO_1', 3]);
  await new Promise(r => setTimeout(r, 300));
  assert.strictEqual(sim.sets.length, 0, 'repeat stops on release');
  engine.keyUp(2);
  assert.strictEqual(sim.sets.length, 0, 'key up only acts on keys with a release');

  // Next page: only that page's sources are watched.
  engine.keyDown(17);
  await tick();
  assert.strictEqual(engine.page.name, 'Auxiliary');
  assert.ok(announced('Auxiliary'));
  assert.deepStrictEqual(sim.activeInputSubs(), ['FUEL_SELECTOR_1']);
  assert.ok(sim.varSubs.get('TRANSPONDER CODE:1').size === 1);
  sim.simvar('TRANSPONDER CODE:1', 7);
  assert.match(text(images.get(4)), /aria-label="0007"/);
  sim.simvar('COM ACTIVE FREQUENCY:1', 124.655);
  assert.match(text(images.get(0)), /aria-label="124\.655"/);
  sim.simvar('KOHLSMAN SETTING MB:1', 1013.25);
  assert.match(text(images.get(3)), /aria-label="1013"/);
  engine.keyDown(3);
  assert.deepStrictEqual(sim.sent.pop(), { event: 'BAROMETRIC', value: 0 }, 'QNH key is a readout and a button');
  assert.match(text(images.get(6)), /BOTH/, 'fuel selector');
  assert.doesNotMatch(text(images.get(14)), /<text/, 'unused key is dark');
  engine.keyDown(2);
  assert.deepStrictEqual(sim.sent.pop(), { event: 'COM_STBY_RADIO_SWAP', value: 0 });
  engine.keyDown(7);
  assert.deepStrictEqual(sim.sets.pop(), ['FUEL_SELECTOR_1', 2]);

  // Round buttons wrap around and return to main.
  engine.keyDown(17);
  await tick();
  assert.strictEqual(engine.page.name, 'Main', 'next wraps');
  assert.strictEqual(sim.varSubs.get('TRANSPONDER CODE:1').size, 0, 'old page unsubscribed');
  engine.keyDown(15);
  await tick();
  assert.strictEqual(engine.page.name, 'Auxiliary', 'prev wraps');
  engine.keyDown(16);
  await tick();
  assert.strictEqual(engine.page.name, 'Main');

  // A press during an announcement only dismisses it; its key up does nothing either.
  engine.announceMs = 10000;
  engine.keyDown(15);
  await tick();
  assert.ok(engine.scene, 'page announcement showing');
  const before2 = sim.sets.length + sim.sent.length;
  engine.keyDown(14);
  engine.keyUp(14);
  assert.strictEqual(engine.scene, null, 'dismissed');
  assert.strictEqual(sim.sets.length + sim.sent.length, before2, 'START not pressed, no release sent');
  engine.announceMs = 1;

  // Unknown aircraft: generic profile, announced as such.
  sim.emit('aircraft', CARAVAN);
  await tick();
  assert.strictEqual(engine.profile.id, 'generic');
  assert.ok(announced('NO PROFILE') && announced('GENERIC'));
  sim.simvar('LIGHT BEACON', true);
  assert.match(text(images.get(5)), /#b8f01c/);
  engine.keyDown(2);
  assert.deepStrictEqual(sim.sent.pop(), { event: 'AVIONICS_MASTER_SET', value: 1 }, 'set-style event from current state');

  // A profile input event the aircraft does not have: that key says N/A, the rest work.
  delete sim.inputValues.LIGHTING_STROBE_0;
  sim.inputs.clear();
  sim.emit('aircraft', C172);
  await tick();
  assert.match(text(images.get(9)), /N\/A/);
  assert.match(text(images.get(5)), /BCN/);

  // Variable exceptions mark readouts unavailable.
  engine.keyDown(17);
  await tick();
  sim.emit('exception', { name: 'NAME_UNRECOGNIZED', about: 'variable TRANSPONDER CODE:1 (number)' });
  assert.match(text(images.get(4)), /N\/A/);

  // Sim gone: back to the status message.
  sim.emit('disconnected');
  assert.match(text(images.get(12)), /NOT CONNECTED/);
  const sentBefore = sim.sent.length + sim.sets.length;
  engine.keyDown(2);
  engine.keyDown(17);
  assert.strictEqual(sim.sent.length + sim.sets.length, sentBefore, 'presses ignored while offline');
  assert.strictEqual(engine.profile, null);
  // The status message sways back and forth for as long as it is up.
  const offlineFrames = () => history.filter(([s]) => s === 12).length;
  const framesBefore = offlineFrames();
  await new Promise(r => setTimeout(r, 350));
  assert.ok(offlineFrames() - framesBefore >= 3, 'NOT CONNECTED keeps moving');

  // Faces: per-value face wins, value layers can read their own source, time format.
  const { keySources } = require(path.join(pluginDir, 'plugin', 'engine'));
  const fk = {
    type: 'readout', read: { var: 'COM ACTIVE FREQUENCY:1', unit: 'MHz' }, decimals: 3,
    face: { layers: [{ kind: 'value', y: 40 }, { kind: 'value', y: 100, read: { var: 'NAV ACTIVE FREQUENCY:1', unit: 'MHz' }, decimals: 2 }] },
    valueFaces: { 1: { layers: [{ kind: 'text', text: 'ONE' }] } },
  };
  assert.deepStrictEqual(keySources(fk).map(s => s.var), ['COM ACTIVE FREQUENCY:1', 'NAV ACTIVE FREQUENCY:1']);
  const two = text(engine.keyImage(fk, 124.85, null, src => (src.var === 'NAV ACTIVE FREQUENCY:1' ? 110.5 : undefined)));
  assert.match(two, /aria-label="124\.850"/);
  assert.match(two, /aria-label="110\.50"/, 'second value from its own source');
  assert.match(text(engine.keyImage(fk, 1)), /aria-label="ONE"/, 'face for value 1');
  // Readout automatic look (user, 2026-11-03): hide the value, add a state bar from the look per value.
  {
    const { style } = require(path.join(pluginDir, 'plugin', 'render'));
    const com = { type: 'readout', label: 'COM1', read: { var: 'COM RECEIVE:1', unit: 'bool' }, states: { 0: 'clear', 1: 'on' }, sublabels: { 0: 'OFF' } };
    assert.match(text(engine.keyImage(com, 1)), /aria-label="1"/, 'shows the value by default');
    assert.ok(!text(engine.keyImage(com, 1)).includes(`fill="${style.on}"`), 'no bar by default');
    const barOnly = { ...com, hideValue: true, stateBar: true };
    const on = text(engine.keyImage(barOnly, 1));
    assert.ok(on.includes(`fill="${style.on}"`) && !/aria-label="1"/.test(on), 'green bar, no number');
    assert.match(text(engine.keyImage(barOnly, 0)), /aria-label="OFF"/, 'sublabel per value kept');
    assert.ok(!text(engine.keyImage(barOnly, 0)).includes(`fill="${style.on}"`), 'clear at 0');
    const both = text(engine.keyImage({ ...com, stateBar: true }, 1));
    assert.ok(both.includes(`fill="${style.on}"`) && /aria-label="1"/.test(both), 'value and bar');
    assert.ok(!/aria-label="1"/.test(text(engine.keyImage({ ...com, hideValue: true }, 1))), 'label only');
  }
  // Rotary level bar (user, 2026-11-03): in the bar's place, filled between the step's min and max.
  {
    const { levelRange } = require(path.join(pluginDir, 'plugin', 'engine'));
    const rot = { type: 'rotary', label: 'PANEL', read: { input: 'DIM' }, suffix: '%', levelBar: true,
      press: { tap: { step: 10, min: 0, max: 80, wrap: true }, hold: { step: 5, min: 0, max: 80, repeatMs: 100 } } };
    assert.deepStrictEqual(levelRange(rot), { min: 0, max: 80 });
    assert.deepStrictEqual(levelRange({ press: { cycle: [0, 1] } }), { min: 0, max: 100 }, 'no step: 0-100');
    const svg = text(engine.keyImage(rot, 40));
    const m = svg.match(/<path d="(M[^"]+)" fill="[^"]+"\/>/);
    assert.ok(m, 'a filled level bar');
    const xs = [...m[1].matchAll(/[ML]([\d.]+) [\d.]+/g)].map(q => +q[1]);
    const { style } = require(path.join(pluginDir, 'plugin', 'render'));
    assert.ok(Math.abs(Math.max(...xs) - (style.bar.x + style.bar.w / 2)) < 0.6, 'half full at 40 of 0-80');
    assert.match(svg, /aria-label="40%"/, 'with the value');
    assert.ok(!/<path d="M[^"]+" fill="[^"]+"\/>/.test(text(engine.keyImage({ ...rot, levelBar: false }, 40))), 'off: no level bar');
  }
  // Only a label: drawn at 65, shrinking only to fit (user, 2026-11-17).
  {
    const capOf = (svg, word) => { const ys = [...svg.split(`aria-label="${word}"`)[1].split('/>')[0].matchAll(/[MLQ ]([\d.]+) ([\d.]+)/g)].map(q => +q[2]); return Math.max(...ys) - Math.min(...ys); };
    const big = text(engine.keyImage({ type: 'button', label: 'AP', press: { event: 'AP_MASTER' } }));
    assert.ok(capOf(big, 'AP') > 40, `a short label alone is big (${capOf(big, 'AP')})`);
    const withSub = text(engine.keyImage({ type: 'button', label: 'AP', sublabel: 'MASTER', press: { event: 'AP_MASTER' } }));
    assert.ok(capOf(withSub, 'AP') < 30, 'with a sublabel it stays at 40');
    const noBar = text(engine.keyImage({ type: 'switch', label: 'AP', read: { input: 'A' }, states: { 0: 'none' }, press: { cycle: [0, 1] } }, 0));
    assert.ok(capOf(noBar, 'AP') > 40, 'a no-bar value with no sublabel leaves only the label');
  }
  // Whole-key border (user, 2026-11-15): white on the automatic look; a Border layer in faces.
  {
    const { validate } = require(path.join(pluginDir, 'plugin', 'profiles'));
    const border = svg => (svg.match(/<rect x="6" y="6" width="132" height="132" rx="12.5" fill="none" stroke="#ffffff" stroke-width="3"\/>/g) || []).length;
    const sw = { type: 'switch', label: 'BAT', read: { input: 'B' }, states: { 0: 'off', 1: 'on' }, press: { cycle: [0, 1] } };
    assert.strictEqual(border(text(engine.keyImage(sw, 1))), 0, 'no border by default');
    assert.strictEqual(border(text(engine.keyImage({ ...sw, border: true }, 1))), 1, 'switch');
    assert.strictEqual(border(text(engine.keyImage({ type: 'readout', label: 'QNH', read: { var: 'K', unit: 'millibars' }, border: true }, 1013))), 1, 'readout');
    assert.strictEqual(border(text(engine.keyImage({ type: 'decor', label: 'LIGHTS', border: true }))), 1, 'decorative');
    // Its colour comes from Key Appearance Defaults (user, 2026-11-17); faces' layers follow it unless set.
    {
      const R = require(path.join(pluginDir, 'plugin', 'render'));
      R.setStyle({ border: '#123456' });
      assert.match(text(engine.keyImage({ ...sw, border: true }, 1)), /stroke="#123456" stroke-width="3"/);
      assert.match(text(engine.keyImage({ ...sw, face: { layers: [{ kind: 'border' }] } }, 1)), /stroke="#123456"/);
      R.setStyle({ border: R.DEFAULT_STYLE.border });
    }
    const png = text(require(path.join(pluginDir, 'plugin', 'render')).tiles.withBorder('data:image/png;base64,iVBORw0KGgo='));
    assert.ok(/<image href="data:image\/png;base64,iVBORw0KGgo="/.test(png) && border(png) === 1, 'a library icon (PNG) is placed under the border');
    // A face draws its own: the box does not add a second one.
    const faced = { ...sw, border: true, face: { layers: [{ kind: 'text', text: 'BAT' }, { kind: 'border', w: 6, color: '#ff0000', r: 20 }] } };
    const f = text(engine.keyImage(faced, 1));
    assert.strictEqual(border(f), 0, 'no automatic border on a face');
    assert.match(f, /<rect x="7.5" y="7.5" width="129" height="129" rx="17" fill="none" stroke="#ff0000" stroke-width="6"\/>/, 'the layer\'s thickness, colour and corner');
    assert.doesNotThrow(() => validate({ id: 'b', fallback: true, pages: [{ keys: { 0: faced } }] }, 'b.json'));
  }
  // Review 2026-11-17: a state-logic key with a face for one step keeps the border on the others.
  {
    const bordered = svg => /fill="none" stroke="#ffffff" stroke-width="3"\/>/.test(svg);
    const lk = { type: 'readout', label: 'APR', border: true,
      logic: { steps: [{ when: [{ read: { var: 'A', unit: 'bool' } }], look: 'on' }], otherwise: { look: 'clear' } },
      logicFaces: { 0: { layers: [{ kind: 'text', text: 'LOC' }] } } };
    assert.ok(!bordered(text(engine.keyImage(lk, 'step 1'))), 'the step with a face: its own layers');
    assert.ok(bordered(text(engine.keyImage(lk, 'otherwise'))), 'the other step: automatic, with the border');
  }
  // Review 2026-11-17: an announcement played from the editor shows even with the sim not running.
  {
    const shown = [];
    const simO = new FakeSim({});
    const eO = new ProfileEngine({ redrawMs: 0, sim: simO, display: { image(s, img) { shown[s] = img; }, title() {}, alert() {} }, profiles: [], renderer: new Renderer(null), announceMs: 1, announceAircraftMs: 200, animateScenes: false });
    eO.start(); // offline: NOT CONNECTED
    eO.previewAnnouncement({ id: 'x', name: 'X', banner: ['CUB', 'XCUB'] });
    assert.match(text(shown[2]), /aria-label="CUB"/, 'the announcement, over the offline screen');
    await new Promise(r => setTimeout(r, 300));
    assert.ok(!/aria-label="CUB"/.test(text(shown[2])), 'and the offline screen back after');
  }
  // No status bar for a value (user, 2026-11-15): look 'none' draws no bar; the sublabel stays put.
  {
    const { validate } = require(path.join(pluginDir, 'plugin', 'profiles'));
    const { style } = require(path.join(pluginDir, 'plugin', 'render'));
    const eng = { type: 'switch', label: 'Engine', read: { input: 'E' }, states: { 0: 'none', 1: 'on' }, sublabels: { 0: 'OFF', 1: 'RUN' }, press: { cycle: [0, 1] } };
    const bars = svg => (svg.match(/<rect x="21.4" y="93.4"/g) || []).length + (svg.match(/stroke-width="[\d.]+"\/>/g) || []).length;
    const off = text(engine.keyImage(eng, 0));
    assert.strictEqual(bars(off), 0, 'no bar at 0');
    assert.match(off, /aria-label="OFF"/, 'sublabel kept');
    // ...and takes the bar's place as the status (user, 2026-11-15): centred on the bar, larger.
    {
      const ys = [...off.split('aria-label="OFF"')[1].split('/>')[0].matchAll(/[MLQ ]([\d.]+) ([\d.]+)/g)].map(q => +q[2]);
      const mid = (Math.min(...ys) + Math.max(...ys)) / 2;
      assert.ok(Math.abs(mid - (style.bar.y + style.bar.h / 2)) < 1.5, `centred on the bar (${mid})`);
      assert.ok(Math.max(...ys) - Math.min(...ys) > 20, 'drawn at status size, not sublabel size');
    }
    const run = text(engine.keyImage(eng, 1));
    assert.ok(run.includes(`fill="${style.on}"`) && /aria-label="RUN"/.test(run), 'green bar at 1');
    assert.match(text(engine.keyImage(eng, 0)), new RegExp(`aria-label="OFF"[^>]*fill="${style.dim}"`));
    assert.strictEqual(bars(text(engine.keyImage({ ...eng, states: { 1: 'on' }, otherwise: 'none' }, 7))), 0, 'Other values: none');
    assert.doesNotThrow(() => validate({ id: 'n', fallback: true, pages: [{ keys: { 0: eng, 1: { type: 'readout', logic: { steps: [{ when: [{ read: { input: 'E' } }], look: 'on' }], otherwise: { look: 'none' } } } } }] }, 'n.json'));
  }
  // Level bar on a readout (user, 2026-11-30): its own Empty at / Full at.
  {
    const { levelRange } = require(path.join(pluginDir, 'plugin', 'engine'));
    const { style } = require(path.join(pluginDir, 'plugin', 'render'));
    const { validate } = require(path.join(pluginDir, 'plugin', 'profiles'));
    const fuel = { type: 'readout', label: 'FUEL', read: { var: 'FUEL LEFT QUANTITY', unit: 'gallons' }, levelBar: true, levelMin: 0, levelMax: 21.5 };
    assert.deepStrictEqual(levelRange(fuel), { min: 0, max: 21.5 });
    assert.deepStrictEqual(levelRange({ ...fuel, levelMin: undefined, levelMax: undefined }), { min: 0, max: 100 }, 'readout without ends: 0-100');
    assert.deepStrictEqual(levelRange({ type: 'rotary', levelMax: 50, press: { step: 1, min: 0, max: 80 } }), { min: 0, max: 50 }, 'a rotary\'s own end wins over its step');
    const svg = text(engine.keyImage(fuel, 10.75));
    const xs = [...svg.match(/<path d="(M[^"]+)" fill="[^"]+"\/>/)[1].matchAll(/[ML]([\d.]+) [\d.]+/g)].map(q => +q[1]);
    assert.ok(Math.abs(Math.max(...xs) - (style.bar.x + style.bar.w / 2)) < 0.6, 'half full at 10.75 of 21.5');
    assert.throws(() => validate({ id: 'l', fallback: true, pages: [{ keys: { 0: { ...fuel, levelMax: 0 } } }] }, 'l.json'), /must differ/);
  }
  // Separator on any key type (user, 2026-11-03).
  {
    const { style } = require(path.join(pluginDir, 'plugin', 'render'));
    const sep = svg => new RegExp(`width="64" height="7" rx="3.5" fill="${style.separator || style.readout}"`).test(svg);
    const sw = { type: 'switch', label: 'BAT', read: { input: 'B' }, states: { 0: 'off', 1: 'on' }, press: { cycle: [0, 1] } };
    assert.ok(!sep(text(engine.keyImage(sw, 1))), 'no separator by default');
    const swS = text(engine.keyImage({ ...sw, separator: true, sublabel: 'MAIN' }, 1));
    assert.ok(sep(swS) && swS.includes(`fill="${style.on}"`) && /aria-label="MAIN"/.test(swS), 'switch: separator, sublabel and bar');
    assert.ok(sep(text(engine.keyImage({ type: 'button', label: 'SWAP', press: { event: 'X' }, separator: true }))), 'button');
    assert.ok(sep(text(engine.keyImage({ type: 'decor', label: 'LIGHTS', separator: true }))), 'decorative');
    assert.ok(sep(text(engine.keyImage({ type: 'readout', label: 'COM1', read: { var: 'C', unit: 'bool' }, hideValue: true, stateBar: true, separator: true }, 1))), 'readout with the value hidden');
  }
  // Level bar (user, 2026-11-03): fill in proportion between min and max, direction, colour bands.
  {
    const { validate } = require(path.join(pluginDir, 'plugin', 'profiles'));
    const lv = (layer, v, valueOf) => text(engine.keyImage({ type: 'rotary', read: { input: 'DIM' }, press: { step: 1 }, face: { layers: [layer] } }, v, null, valueOf));
    // The fill is a polygon (the dock ignores clip paths): its bounding box, rounded, and colour.
    const fill = svg => {
      const m = svg.match(/<path d="(M[^"]+)" fill="([^"]+)"\/>/);
      if (!m) return null;
      const pts = [...m[1].matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map(q => [+q[1], +q[2]]);
      const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
      const r = n => Math.round(n * 10) / 10;
      return { x: r(Math.min(...xs)), y: r(Math.min(...ys)), w: r(Math.max(...xs) - Math.min(...xs)), h: r(Math.max(...ys) - Math.min(...ys)), color: m[2] };
    };
    const box = { kind: 'level', x: 10, y: 100, w: 120, h: 30, color: '#00ff00' };
    assert.deepStrictEqual(fill(lv(box, 50)), { x: 10, y: 100, w: 60, h: 30, color: '#00ff00' }, 'half, from the left');
    assert.deepStrictEqual(fill(lv({ ...box, dir: 'left' }, 25)), { x: 100, y: 100, w: 30, h: 30, color: '#00ff00' }, 'a quarter, from the right');
    const tall = { kind: 'level', dir: 'up', x: 110, y: 10, w: 20, h: 100, min: 0, max: 50, color: '#00ff00' };
    assert.deepStrictEqual(fill(lv(tall, 10)), { x: 110, y: 90, w: 20, h: 20, color: '#00ff00' }, 'upright, from the bottom, own range');
    assert.deepStrictEqual(fill(lv({ ...tall, dir: 'down' }, 60)), { x: 110, y: 10, w: 20, h: 100, color: '#00ff00' }, 'clamped to full');
    // No corner sticks out of the rounded bar: every point of a part fill lies inside its shape.
    {
      const svg = lv({ ...box, r: 15 }, 50);
      const pts = [...svg.match(/<path d="(M[^"]+)"/)[1].matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map(q => [+q[1], +q[2]]);
      const inside = ([px, py]) => { const cx = Math.min(Math.max(px, 10 + 15), 130 - 15), cy = Math.min(Math.max(py, 100 + 15), 130 - 15); return Math.hypot(px - cx, py - cy) <= 15.01; };
      assert.ok(pts.every(inside), 'fill stays inside the round ends');
      assert.ok(!/clip-path/.test(svg), 'no clip path');
    }
    assert.strictEqual(fill(lv(box, undefined)), null, 'unknown: outline only');
    assert.strictEqual(fill(lv(box, 0)), null, 'empty: outline only');
    const banded = { ...box, bands: [{ below: 25, color: '#ffcc00' }, { below: 10, color: '#ff0000' }, { above: 90, color: '#0000ff' }] };
    assert.deepStrictEqual([60, 20, 5, 95].map(v => fill(lv(banded, v)).color), ['#00ff00', '#ffcc00', '#ff0000', '#0000ff'], 'the tightest band wins');
    assert.strictEqual(fill(lv({ ...box, read: { var: 'FUEL TOTAL QUANTITY', unit: 'gallons' }, max: 56 }, 3, src => (src.var === 'FUEL TOTAL QUANTITY' ? 14 : undefined))).w, 30, 'its own source');
    assert.deepStrictEqual(keySources({ read: { input: 'A' }, face: { layers: [{ kind: 'level', read: { var: 'B', unit: 'percent' } }] } }).map(x => x.input || x.var), ['A', 'B']);
    const lp = layers => ({ id: 'l', fallback: true, pages: [{ keys: { 0: { type: 'readout', read: { input: 'A' }, face: { layers } } } }] });
    assert.doesNotThrow(() => validate(lp([banded]), 'l.json'));
    assert.throws(() => validate(lp([{ kind: 'level', dir: 'sideways' }]), 'l.json'), /direction must be/);
    assert.throws(() => validate(lp([{ kind: 'level', bands: [{ color: '#fff' }] }]), 'l.json'), /band 1 needs either/);
  }
  assert.strictEqual(formatValue({ format: 'time' }, 13 * 3600 + 7 * 60 + 30), '13:07');
  // Decorative keys: label and sublabel, or a face; no source, no press.
  {
    const { validate } = require(path.join(pluginDir, 'plugin', 'profiles'));
    const d = { type: 'decor', label: 'LIGHTS', sublabel: 'INTERIOR' };
    validate({ id: 'x', match: {}, pages: [{ keys: { 0: d } }] }, 'x');
    assert.deepStrictEqual(keySources(d), []);
    assert.match(text(engine.keyImage(d)), /aria-label="LIGHTS".*aria-label="INTERIOR"/s);
    assert.match(text(engine.keyImage({ ...d, face: { layers: [{ kind: 'text', text: 'ART' }, { kind: 'sublabel' }] } })), /aria-label="ART".*aria-label="INTERIOR"/s);
    assert.throws(() => validate({ id: 'x', match: {}, pages: [{ keys: { 0: { ...d, press: { event: 'X' } } } }] }, 'x'), /decorative/);
    // A match pattern that is not a valid regular expression is refused, not left to break
    // aircraft matching for every profile (review 2026-10-30).
    assert.throws(() => validate({ id: 'x', match: { title: ['C17[2'] }, pages: [{ keys: {} }] }, 'x'), /not a valid pattern/);
  }

  // A bar layer can show a fixed look instead of the key's state (user, 2026-10-30): a readout
  // with a face per TRANSPONDER STATE value, each with its own bar.
  {
    const xk = { type: 'readout', label: 'XPDR', read: { var: 'TRANSPONDER STATE:1', unit: 'number' }, valueFaces: {
      1: { layers: [{ kind: 'bar', look: 'armed' }] }, 3: { layers: [{ kind: 'bar', look: 'off' }] },
      4: { layers: [{ kind: 'bar', look: 'on' }] }, 0: { layers: [{ kind: 'bar', look: 'clear' }] } } };
    assert.match(text(engine.keyImage(xk, 1)), /fill="#ffffff"/, 'white');
    assert.match(text(engine.keyImage(xk, 3)), /fill="#f0204c"/, 'red');
    assert.match(text(engine.keyImage(xk, 4)), /fill="#b8f01c"/, 'green');
    assert.match(text(engine.keyImage(xk, 0)), /fill="none"/, 'clear');
    assert.match(text(engine.keyImage({ type: 'switch', read: { input: 'X' }, states: { 1: 'on' }, face: { layers: [{ kind: 'bar' }] } }, 1)), /fill="#b8f01c"/, 'no look: follows the state');
  }

  // Switch (armable), as saved before the key editor redesign: migrated to a readout with state
  // logic (active, else armed, else otherwise); both sources watched.
  {
    const ak = {
      type: 'armable', label: 'APR', read: { var: 'AUTOPILOT APPROACH ACTIVE', unit: 'bool' },
      armed: { var: 'AUTOPILOT APPROACH ARM', unit: 'bool' }, sublabels: { active: 'LOC', armed: 'ARM' },
    };
    assert.deepStrictEqual(keySources(ak).map(s => s.var), ['AUTOPILOT APPROACH ACTIVE', 'AUTOPILOT APPROACH ARM']);
    const img = (active, armed) => text(engine.keyImage(ak, active, null, s => (s.var === 'AUTOPILOT APPROACH ARM' ? armed : undefined)));
    assert.match(img(1, 1), /fill="#b8f01c"/, 'active wins over armed');
    assert.match(img(1, 1), /aria-label="LOC"/);
    assert.match(img(0, 1), /fill="#ffffff"/, 'armed: white bar');
    assert.match(img(0, 1), /aria-label="ARM"/);
    assert.match(img(0, 0), /fill="none"/, 'otherwise: outline');
    assert.match(img(undefined, undefined), /fill="none"/, 'nothing known: outline');
    assert.match(img(undefined, 1), /fill="#ffffff"/, 'what is known counts: armed (the old ladder waited for active)');
    assert.match(text(engine.keyImage({ ...ak, otherwise: 'off' }, 0, null, () => 0)), /fill="#f0204c"/, 'otherwise can be off');
    assert.match(text(engine.keyImage({ ...ak, activeIs: 2 }, 2, null, () => 0)), /fill="#b8f01c"/, 'activeIs');
    assert.match(text(engine.keyImage(ak, 'armed')), /fill="#ffffff"/, 'editor preview by step name');
    const faced = { ...ak, valueFaces: { armed: { layers: [{ kind: 'text', text: 'ARMED FACE' }] } } };
    assert.match(text(engine.keyImage(faced, 0, null, () => 1)), /aria-label="ARMED FACE"/, 'face per step');
    const { tiles } = require(path.join(pluginDir, 'plugin', 'render'));
    const armedIcon = text(tiles.armedIcon('data:image/png;base64,AAAA'));
    assert.match(armedIcon, /<image href="data:image\/png;base64,AAAA"/, 'PNG icon: its clear version');
    assert.match(armedIcon, /fill="#ffffff"/, 'with the bar filled white');
    const { validate } = require(path.join(pluginDir, 'plugin', 'profiles'));
    assert.throws(() => validate({ id: 'x', match: {}, pages: [{ keys: { 0: { type: 'armable', read: ak.read } } }] }, 'x'), /step 2 needs at least one condition/);
    validate({ id: 'x', match: {}, pages: [{ keys: { 0: ak } }] }, 'x');

    // A custom face shows the sublabel for the current step through a Sublabel layer.
    const facedSub = { ...ak, face: { layers: [{ kind: 'text', text: 'APR' }, { kind: 'sublabel' }, { kind: 'bar' }] } };
    assert.match(text(engine.keyImage(facedSub, 0, null, () => 1)), /aria-label="ARM"/, 'face sublabel when armed');
    assert.match(text(engine.keyImage(facedSub, 1, null, () => 0)), /aria-label="LOC"/, 'face sublabel when active');
    assert.doesNotMatch(text(engine.keyImage(facedSub, 0, null, () => 0)), /aria-label="(ARM|LOC)"/, 'none otherwise');
    const swFace = { type: 'switch', read: { input: 'X' }, states: { 0: 'off', 1: 'on' }, sublabels: { 0: 'OFF', 1: 'ARM' }, face: { layers: [{ kind: 'sublabel' }] } };
    assert.match(text(engine.keyImage(swFace, 1)), /aria-label="ARM"/, 'face sublabel per value on a switch');
    // A Sublabel layer with its own source: text per that source's value, else its fallback.
    const own = { type: 'readout', read: { var: 'A', unit: 'number' }, face: { layers: [
      { kind: 'sublabel', read: { var: 'GPS DRIVES NAV1', unit: 'number' }, sublabels: { 1: 'GPS' }, sublabel: 'VLOC' }] } };
    assert.deepStrictEqual(keySources(own).map(s => s.var), ['A', 'GPS DRIVES NAV1'], 'its source is watched');
    assert.match(text(engine.keyImage(own, 5, null, s => (s.var === 'GPS DRIVES NAV1' ? 1 : undefined))), /aria-label="GPS"/);
    assert.match(text(engine.keyImage(own, 5, null, s => (s.var === 'GPS DRIVES NAV1' ? 0 : undefined))), /aria-label="VLOC"/, 'other values');

    // "or": ILS capture or GPS approach active; APR selected as armed.
    const both = {
      type: 'armable', label: 'APR', read: { var: 'AUTOPILOT APPROACH CAPTURED', unit: 'bool' },
      activeOr: [{ read: { var: 'AUTOPILOT APPROACH ACTIVE', unit: 'bool' } }],
      armed: { var: 'AUTOPILOT APPROACH HOLD', unit: 'bool' },
    };
    assert.deepStrictEqual(keySources(both).map(s => s.var), ['AUTOPILOT APPROACH CAPTURED', 'AUTOPILOT APPROACH ACTIVE', 'AUTOPILOT APPROACH HOLD']);
    const at = vals => text(engine.keyImage(both, vals.captured, null, src => vals[{ 'AUTOPILOT APPROACH ACTIVE': 'gps', 'AUTOPILOT APPROACH HOLD': 'hold' }[src.var]]));
    assert.match(at({ captured: 1, gps: 0, hold: 1 }), /fill="#b8f01c"/, 'ILS captured: active');
    assert.match(at({ captured: 0, gps: 1, hold: 1 }), /fill="#b8f01c"/, 'GPS approach active: active');
    assert.match(at({ captured: 0, gps: 0, hold: 1 }), /fill="#ffffff"/, 'selected only: armed');
    assert.match(at({ captured: 0, gps: 0, hold: 0 }), /fill="none"/, 'off');
    assert.match(at({ captured: undefined, gps: 1, hold: 1 }), /fill="#b8f01c"/, 'an "or" source alone is enough');
    const armedOr = { ...ak, armedOr: [{ read: { var: 'B', unit: 'bool' }, is: 2 }] };
    assert.match(text(engine.keyImage(armedOr, 0, null, s => (s.var === 'B' ? 2 : 0))), /fill="#ffffff"/, 'armed "or" with its own value');
    assert.throws(() => validate({ id: 'x', match: {}, pages: [{ keys: { 0: { ...both, activeOr: [{ read: { var: '' } }] } } }] }, 'x'), /condition needs an input event/);
  }

  // Page names slide sideways while shown; keys without text are not resent each frame.
  {
    const sim2 = new FakeSim({ ...sim.inputValues, LIGHTING_STROBE_0: 0 });
    const frames = new Map(); // slot -> distinct images
    const disp = { image: (s, u) => { if (!frames.has(s)) frames.set(s, new Set()); frames.get(s).add(u); }, title() {}, alert() {} };
    const e2 = new ProfileEngine({ redrawMs: 0, sim: sim2, display: disp, profiles, renderer: new Renderer(null), announceMs: 400, announceAircraftMs: 1, sceneFps: 20 });
    e2.start();
    sim2.emit('connected');
    sim2.emit('aircraft', C172);
    await new Promise(r => setTimeout(r, 50));
    frames.clear();
    e2.keyDown(17);
    await new Promise(r => setTimeout(r, 450));
    const sceneFrames = s => [...(frames.get(s) || [])].filter(u => u.includes('id%3D%22scene%22')).length;
    assert.ok(sceneFrames(7) >= 4, `middle row slides (${sceneFrames(7)} frames)`);
    assert.strictEqual(sceneFrames(2), 1, 'top row has no text: drawn once');
  }

  assert.strictEqual(formatValue({ decimals: 1 }, 1013.25), '1013.3');
  assert.strictEqual(formatValue({}, undefined), '---');
  // Level bar Show position (user, 2026-12-04): a line where the value is, moving with it, drawn
  // over the outline; a fill otherwise.
  {
    const eL = new ProfileEngine({ redrawMs: 0, sim: new FakeSim({}), display: { image() {}, title() {}, alert() {} }, profiles: [], renderer: new Renderer(null) });
    const k = { type: 'readout', read: { var: 'X', unit: 'number' }, levelBar: true, levelShow: 'position', hideValue: true };
    const marker = v => { const m = text(eL.keyImage(k, v)).match(/stroke-width="\d+"\/><path d="M([\d.]+) /); return m && Number(m[1]); };
    assert.ok(marker(20) < marker(50) && marker(50) < marker(80), 'the line moves with the value, after the outline');
    assert.ok(marker(0) !== null && marker(100) !== null && marker(-5) === marker(0), 'shown at the ends, clamped outside the range');
    const fill = text(eL.keyImage({ ...k, levelShow: undefined }, 50));
    assert.doesNotMatch(fill, /stroke-width="\d+"\/><path d="M/, 'a fill is drawn under the outline');
    const { validate } = require(path.join(pluginDir, 'plugin', 'profiles'));
    assert.throws(() => validate({ id: 'x', match: {}, pages: [{ keys: { 0: { ...k, levelShow: 'dot' } } }] }, 'x'), /show must be fill or position/);
    assert.throws(() => validate({ id: 'x', match: {}, pages: [{ keys: { 0: { type: 'readout', read: { var: 'X', unit: 'number' }, face: { layers: [{ kind: 'level', show: 'dot' }] } } } }] }, 'x'), /show must be fill or position/);
  }
  // "+ and" conditions (user, 2026-12-05): NAV only when NAV1 LOCK is 1 and GPS DRIVES NAV1 is 0;
  // the "and" parts are watched; press by state uses the same rule.
  {
    const { keySources } = require(path.join(pluginDir, 'plugin', 'engine'));
    const eA2 = new ProfileEngine({ redrawMs: 0, sim: new FakeSim({}), display: { image() {}, title() {}, alert() {} }, profiles: [], renderer: new Renderer(null) });
    const LOCK = { var: 'AUTOPILOT NAV1 LOCK', unit: 'bool' }, GPS = { var: 'GPS DRIVES NAV1', unit: 'bool' };
    const k = { type: 'readout', logic: { steps: [{ when: [{ read: LOCK, and: [{ read: GPS, is: 0 }] }], look: 'on', sublabel: 'NAV' }], otherwise: { look: 'clear', sublabel: 'ROL' } } };
    const sub = (lock, gps) => (text(eA2.keyImage(k, undefined, null, s => (s.var === LOCK.var ? lock : s.var === GPS.var ? gps : undefined))).match(/aria-label="(NAV|ROL)"/) || [])[1];
    assert.strictEqual(sub(1, 0), 'NAV', 'both hold');
    assert.strictEqual(sub(1, 1), 'ROL', 'and part not met');
    assert.strictEqual(sub(0, 0), 'ROL', 'main part not met');
    assert.strictEqual(sub(1, undefined), 'ROL', 'and part unknown: not met');
    assert.ok(keySources(k).some(s => s.var === GPS.var), 'the and part is watched');
    const { validate } = require(path.join(pluginDir, 'plugin', 'profiles'));
    assert.throws(() => validate({ id: 'x', match: {}, pages: [{ keys: { 0: { ...k, logic: { steps: [{ when: [{ read: LOCK, and: [{}] }] }] } } } }] }, 'x'), /condition and 1 is missing|and 1 needs/);
    // Press by state with "and".
    const simA = new FakeSim({});
    const prof = { id: 'a', fallback: true, pages: [{ name: 'P', keys: { 0: { type: 'button', label: 'X', pressWhen: [{ when: [{ read: LOCK, and: [{ read: GPS, is: 0 }] }], press: { event: 'VLOC' } }], press: { event: 'OTHER' } } } }] };
    const eP2 = new ProfileEngine({ redrawMs: 0, sim: simA, display: { image() {}, title() {}, alert() {} }, profiles: [prof], renderer: new Renderer(null), announceMs: 1, announceAircraftMs: 1 });
    eP2.start(); simA.emit('connected'); simA.emit('aircraft', { title: 'X', atcModel: '', path: 'x' });
    await tick(); await tick();
    simA.simvar('AUTOPILOT NAV1 LOCK', 1); simA.simvar('GPS DRIVES NAV1', 1);
    eP2.keyDown(0); eP2.keyUp(0);
    assert.strictEqual(simA.sent.pop().event, 'OTHER');
    simA.simvar('GPS DRIVES NAV1', 0);
    eP2.keyDown(0); eP2.keyUp(0);
    assert.strictEqual(simA.sent.pop().event, 'VLOC', 'press by state: both hold');
  }
  // State bar layer with its own source (user, 2026-12-05): look per value, otherwise, clear
  // while unknown; the source is watched.
  {
    const { style } = require(path.join(pluginDir, 'plugin', 'render'));
    const { keySources } = require(path.join(pluginDir, 'plugin', 'engine'));
    const eS2 = new ProfileEngine({ redrawMs: 0, sim: new FakeSim({}), display: { image() {}, title() {}, alert() {} }, profiles: [], renderer: new Renderer(null) });
    const GEN = { var: 'L:var_GeneratorOffIndicator_readonly', unit: 'number' };
    const k = { type: 'switch', label: 'GEN', read: { var: 'L:var_GeneratorSwitch', unit: 'number' }, face: { layers: [{ kind: 'bar', read: GEN, states: { 1: 'off' }, otherwise: 'on' }] } };
    const img = v => text(eS2.keyImage(k, 0, null, src => (src.var === GEN.var ? v : undefined)));
    assert.match(img(1), new RegExp(`fill="${style.off}"`), 'red at 1');
    assert.match(img(0), new RegExp(`fill="${style.on}"`), 'otherwise green');
    assert.doesNotMatch(img(undefined), new RegExp(`fill="(${style.on}|${style.off})"`), 'clear while unknown');
    assert.ok(keySources(k).some(s => s.var === GEN.var), 'its source is watched');
    const { validate } = require(path.join(pluginDir, 'plugin', 'profiles'));
    assert.throws(() => validate({ id: 'x', match: {}, pages: [{ keys: { 0: { ...k, face: { layers: [{ kind: 'bar', read: GEN, states: { 1: 'blue' } }] } } } }] }, 'x'), /state bar look for 1 must be/);
  }
  // Live value colour bands (user, 2026-12-04): the number as shown (after convert) decides.
  {
    const eB = new ProfileEngine({ redrawMs: 0, sim: new FakeSim({}), display: { image() {}, title() {}, alert() {} }, profiles: [], renderer: new Renderer(null) });
    const k = { type: 'readout', read: { var: 'X', unit: 'number' }, convert: 'f-c', face: { layers: [{ kind: 'value', color: '#00ff00', bands: [{ above: 25, color: '#ff0000' }, { below: 15, color: '#0000ff' }] }] } };
    const col = v => (text(eB.keyImage(k, v)).match(/aria-label="[^"]*" d="[^"]+" fill="([^"]+)"/) || [])[1];
    assert.strictEqual(col(70), '#00ff00', '21 °C: plain');
    assert.strictEqual(col(80), '#ff0000', '27 °C: above 25');
    assert.strictEqual(col(55), '#0000ff', '13 °C: below 15');
    assert.strictEqual(col(undefined), '#00ff00', 'no value: plain');
    const { validate } = require(path.join(pluginDir, 'plugin', 'profiles'));
    assert.throws(() => validate({ id: 'x', match: {}, pages: [{ keys: { 0: { ...k, face: { layers: [{ kind: 'value', bands: [{ color: '#f00' }] }] } } } }] }, 'x'), /live value band 1 needs either/);
  }
  // Convert (user, 2026-12-04): only the number shown; per-value texts use the sim's value.
  assert.strictEqual(formatValue({ convert: 'f-c', suffix: '°C' }, 70), '21°C');
  assert.strictEqual(formatValue({ convert: 'f-c', decimals: 1 }, 50), '10.0');
  assert.strictEqual(formatValue({ convert: 'f-c' }, 32.4), '0', 'no "-0"');
  assert.strictEqual(formatValue({ convert: 'inhg-hpa' }, 29.92), '1013');
  assert.strictEqual(formatValue({ convert: 'm-ft' }, -304.8), '-1000', 'metres to feet');
  assert.strictEqual(formatValue({ convert: 'm-ft' }, 4572), '15000');
  assert.strictEqual(formatValue({ convert: 'f-c', text: { 100: 'HOT' } }, 100), 'HOT');
  // Offset (user, 2026-12-07): added before converting (a knob reading 0-50 for 50-100 °F).
  assert.strictEqual(formatValue({ offset: 50, convert: 'f-c', suffix: '°C' }, 0), '10°C');
  assert.strictEqual(formatValue({ offset: 50, convert: 'f-c', suffix: '°C' }, 50), '38°C');
  assert.strictEqual(formatValue({ offset: 50 }, 26), '76', 'on its own too');
  {
    const { validate } = require(path.join(pluginDir, 'plugin', 'profiles'));
    assert.throws(() => validate({ id: 'x', match: {}, pages: [{ keys: { 0: { type: 'readout', read: { var: 'X', unit: 'number' }, convert: 'f-k' } } }] }, 'x'), /unknown conversion "f-k"/);
    assert.throws(() => validate({ id: 'x', match: {}, pages: [{ keys: { 0: { type: 'readout', read: { var: 'X', unit: 'number' }, face: { layers: [{ kind: 'value', convert: 'x' }] } } } }] }, 'x'), /unknown conversion "x"/);
  }
  // Presses that write a simvar (press.var): cycle from its current value, step, hold.
  {
    const sim3 = new FakeSim({});
    const xpdr = { var: 'TRANSPONDER STATE:1', unit: 'number' };
    const prof = { id: 't', fallback: true, pages: [{ name: 'P', keys: {
      0: { type: 'switch', label: 'XPDR', read: xpdr, states: { 4: 'on' }, press: { cycle: [3, 4], var: xpdr } },
      1: { type: 'button', label: 'UP', press: { step: 1, max: 5, var: { var: 'OTHER', unit: 'number' } } },
      2: { type: 'button', label: 'HOLD', press: { hold: 1, release: 0, var: { var: 'HELD', unit: 'number' } } },
    } }] };
    const imgs = new Map();
    const e3 = new ProfileEngine({ redrawMs: 0, sim: sim3, display: { image: (s, u) => imgs.set(s, u), title() {}, alert() {} }, profiles: [prof], renderer: new Renderer(null), announceMs: 1, announceAircraftMs: 1 });
    e3.start();
    sim3.emit('connected');
    sim3.emit('aircraft', { title: 'X', atcModel: '', path: 'x' });
    await tick(); await tick();
    sim3.simvar('TRANSPONDER STATE:1', 3);
    sim3.simvar('OTHER', 2);
    e3.keyDown(0); e3.keyUp(0);
    assert.deepStrictEqual(sim3.varSets.pop(), ['TRANSPONDER STATE:1', 4], 'cycle 3 -> 4 written to the simvar');
    assert.match(text(imgs.get(0)), /#b8f01c/, 'key follows the simvar the sim now reports');
    e3.keyDown(0);
    assert.deepStrictEqual(sim3.varSets.pop(), ['TRANSPONDER STATE:1', 3], 'and back');
    e3.keyDown(1);
    assert.deepStrictEqual(sim3.varSets.pop(), ['OTHER', 3], 'step from the written simvar\'s own value');
    e3.keyDown(2); e3.keyUp(2);
    assert.deepStrictEqual(sim3.varSets.slice(-2), [['HELD', 1], ['HELD', 0]], 'hold and release');
    assert.strictEqual(sim3.sets.length, 0, 'no input events touched');
  }

  // Press by state (user, 2026-12-01): the first case with a condition met picks the press, else
  // the key's own; chosen at key down and kept for the release.
  {
    const simP = new FakeSim({});
    const HDG = { var: 'L:HDG', unit: 'number' };
    const VS = { var: 'L:VS', unit: 'number' };
    const prof = { id: 'p', fallback: true, pages: [{ name: 'P', keys: {
      0: { type: 'button', label: 'HDG', read: HDG, pressWhen: [{ when: [{ read: HDG }], press: { event: 'AP_HDG_HOLD_OFF' } }], press: { event: 'AP_HDG_HOLD_ON' } },
      1: { type: 'button', label: 'UP', pressWhen: [{ when: [{ read: { var: 'L:ALT', unit: 'number' } }, { read: VS, is: 4 }], press: { tap: { event: 'VS_UP' }, hold: { event: 'VS_UP_FAST' } } }], press: { event: 'PITCH_UP' } },
      2: { type: 'button', label: 'SPR', pressWhen: [{ when: [{ read: HDG }], press: { event: 'A', value: 1, release: 0 } }], press: { event: 'B', value: 1, release: 0 } },
      3: { type: 'button', label: 'NIL', pressWhen: [{ when: [{ read: VS, is: 4 }] }], press: { event: 'ONLY_OFF_VS' } },
    } }] };
    const eP = new ProfileEngine({ redrawMs: 0, sim: simP, display: { image() {}, title() {}, alert() {} }, profiles: [prof], renderer: new Renderer(null), announceMs: 1, announceAircraftMs: 1 });
    eP.start();
    simP.emit('connected');
    simP.emit('aircraft', { title: 'X', atcModel: '', path: 'x' });
    await tick(); await tick();
    const last = () => simP.sent[simP.sent.length - 1];
    eP.keyDown(0); eP.keyUp(0);
    assert.strictEqual(last().event, 'AP_HDG_HOLD_ON', 'state not known yet: otherwise');
    simP.simvar('L:HDG', 1);
    eP.keyDown(0); eP.keyUp(0);
    assert.strictEqual(last().event, 'AP_HDG_HOLD_OFF', 'HDG on: the case');
    simP.simvar('L:HDG', 0);
    eP.keyDown(0); eP.keyUp(0);
    assert.strictEqual(last().event, 'AP_HDG_HOLD_ON', 'HDG off: otherwise');
    simP.simvar('L:VS', 1); simP.simvar('L:ALT', 0);
    eP.keyDown(1); eP.keyUp(1);
    assert.strictEqual(last().event, 'PITCH_UP', 'no condition met');
    simP.simvar('L:VS', 4);
    eP.keyDown(1); eP.keyUp(1);
    assert.strictEqual(last().event, 'VS_UP', 'any condition met (is 4): the case\'s tap');
    eP.keyDown(1); await new Promise(r => setTimeout(r, 450)); eP.keyUp(1);
    assert.strictEqual(last().event, 'VS_UP_FAST', 'and its hold');
    // Chosen at key down: the state changing while held does not swap the release.
    simP.simvar('L:HDG', 1);
    simP.sent.length = 0;
    eP.keyDown(2); simP.simvar('L:HDG', 0); eP.keyUp(2);
    assert.deepStrictEqual(simP.sent.map(a => [a.event, a.value]), [['A', 1], ['A', 0]], 'release from the press chosen at key down');
    // Review 2026-12-05: the page or aircraft changing mid-hold sends the release then, once.
    simP.sent.length = 0;
    eP.keyDown(2);
    eP.setPage(0);
    await tick();
    eP.keyUp(2);
    assert.deepStrictEqual(simP.sent.map(a => [a.event, a.value]), [['B', 1], ['B', 0]], 'released when the page changed, not again on key up');
    simP.simvar('L:VS', 4); simP.simvar('L:HDG', 0); // re-subscribed: the sim reports them again
    simP.sent.length = 0;
    eP.keyDown(3); eP.keyUp(3);
    assert.deepStrictEqual(simP.sent, [], 'a case with no press does nothing');
    simP.simvar('L:VS', 1);
    eP.keyDown(3); eP.keyUp(3);
    assert.strictEqual(last().event, 'ONLY_OFF_VS', 'otherwise still acts');
    const { validate } = require(path.join(pluginDir, 'plugin', 'profiles'));
    validate(prof, 'p');
    assert.throws(() => validate({ id: 'x', match: {}, pages: [{ keys: { 0: { type: 'button', pressWhen: [{ when: [], press: { event: 'A' } }] } } }] }, 'x'), /case 1 needs at least one condition/);
    assert.throws(() => validate({ id: 'x', match: {}, pages: [{ keys: { 0: { type: 'button', pressWhen: [{ when: [{ read: HDG }], press: { event: '' } }] } } }] }, 'x'), /case 1: "Send a sim event" needs/);
  }

  // Segment fonts (user, 2026-12-01): per key font, value font and colour, unlit segments behind;
  // characters the 7-segment font lacks come from the default font; the shared style is restored.
  {
    const { style } = require(path.join(pluginDir, 'plugin', 'render'));
    const eS = new ProfileEngine({ redrawMs: 0, sim: new FakeSim({}), display: { image() {}, title() {}, alert() {} }, profiles: [], renderer: new Renderer(null) });
    const plain = text(eS.keyImage({ type: 'readout', label: 'ALT', read: { var: 'X', unit: 'feet' } }, '16300'));
    const seg = text(eS.keyImage({ type: 'readout', label: 'ALT', read: { var: 'X', unit: 'feet' }, valueFont: '7-Segment Bold', valueColor: '#ff5a1f', unlit: '#2a1208' }, '16,300'));
    assert.match(seg, /fill="#2a1208"\/><path aria-label="16,300" d="[^"]+" fill="#ff5a1f"/, 'unlit segments drawn first, then the value in its colour');
    const pathOf = (svg, label) => (svg.match(new RegExp(`aria-label="${label}" d="([^"]+)"`)) || [])[1];
    assert.notStrictEqual(pathOf(seg, 'ALT'), undefined);
    assert.strictEqual(pathOf(seg, 'ALT'), pathOf(plain, 'ALT'), 'the label keeps the default font');
    assert.notStrictEqual(pathOf(seg, '16,300'), pathOf(plain, '16300'));
    assert.strictEqual(style.readout, '#4fc3f7', 'shared style put back');
    assert.strictEqual(style.valueFont, undefined);
    const noUnlit = text(eS.keyImage({ type: 'readout', read: { var: 'X', unit: 'feet' }, font: 'Anton', unlit: '#2a1208' }, '5'));
    assert.doesNotMatch(noUnlit, /#2a1208/, 'unlit segments only with a segment font');
    const face = text(eS.keyImage({ type: 'readout', read: { var: 'X', unit: 'number' }, face: { layers: [{ kind: 'text', text: 'ROL', font: '14-Segment Bold', unlit: '#111111', color: '#ff0000' }] } }, 1));
    assert.match(face, /fill="#111111"\/><path aria-label="ROL"/, 'face text layer with its own font and unlit segments');
  }

  // Fractional steps keep their fractions; a step never starts from another variable's value
  // (user report 2026-12-07: a 0.2778 step on a 0-100 heading bug input event, the key showing
  // the heading in degrees).
  {
    const simF = new FakeSim({ BUG: 24.67 });
    const prof = { id: 'f', fallback: true, pages: [{ name: 'P', keys: {
      0: { type: 'button', read: { var: 'HDG', unit: 'degrees' }, press: { step: 0.2778, min: 0, max: 100, wrap: true, input: 'BUG' } },
    } }] };
    const eF = new ProfileEngine({ redrawMs: 0, sim: simF, display: { image() {}, title() {}, alert() {} }, profiles: [prof], renderer: new Renderer(null), announceMs: 1, announceAircraftMs: 1 });
    eF.start(); simF.emit('connected'); simF.emit('aircraft', { title: 'X', atcModel: '', path: 'x' });
    await tick(); await tick();
    simF.simvar('HDG', 88.8);
    eF.watches.get('input:BUG').value = undefined; // not reported yet
    eF.keyDown(0); eF.keyUp(0);
    assert.strictEqual(simF.sets.length, 0, 'not stepped from the heading in degrees');
    simF.input('BUG', 24.67);
    eF.keyDown(0); eF.keyUp(0);
    assert.deepStrictEqual(simF.sets.pop(), ['BUG', 24.9478], 'fraction kept: 24.67 + 0.2778');
  }

  // Wait step (user, 2026-12-15): a momentary switch as set 1, wait, set 0. The rest runs after a
  // page change; it is dropped when the aircraft changes.
  {
    const simW = new FakeSim({});
    const V = { var: 'L:Mom', unit: 'number' };
    const press = [{ set: 1, var: V }, { wait: 60 }, { set: 0, var: V }];
    const prof = { id: 'w', fallback: true, pages: [{ name: 'A', keys: { 0: { type: 'button', label: 'M', press } } }, { name: 'B', keys: {} }] };
    const eW = new ProfileEngine({ redrawMs: 0, sim: simW, display: { image() {}, title() {}, alert() {} }, profiles: [prof], renderer: new Renderer(null), announceMs: 1, announceAircraftMs: 1 });
    eW.start(); simW.emit('connected'); simW.emit('aircraft', { title: 'X', atcModel: '', path: 'x' });
    await tick(); await tick();
    eW.keyDown(0); eW.keyUp(0);
    assert.deepStrictEqual(simW.varSets, [['L:Mom', 1]], 'first action at once');
    await new Promise(r => setTimeout(r, 90));
    assert.deepStrictEqual(simW.varSets.slice(-1), [['L:Mom', 0]], 'the rest after the wait');
    simW.varSets.length = 0;
    eW.keyDown(0); eW.keyUp(0);
    eW.setPage(1);
    await new Promise(r => setTimeout(r, 90));
    assert.deepStrictEqual(simW.varSets, [['L:Mom', 1], ['L:Mom', 0]], 'a page change does not leave it set');
    await eW.setPage(0);
    await new Promise(r => setTimeout(r, 20)); // the page announcement goes first
    simW.varSets.length = 0;
    eW.keyDown(0); eW.keyUp(0);
    simW.emit('aircraft', { title: 'Y', atcModel: '', path: 'y' });
    await new Promise(r => setTimeout(r, 90));
    assert.deepStrictEqual(simW.varSets, [['L:Mom', 1]], 'dropped when the aircraft changes');
    const { validate } = require(path.join(pluginDir, 'plugin', 'profiles'));
    assert.throws(() => validate({ id: 'x', match: {}, pages: [{ keys: { 0: { type: 'button', press: [{ set: 1, var: V }, { wait: 90000 }] } } }] }, 'x'), /wait must be 0 to 60000/);
  }

  // Run code (user, 2026-12-17): H: events through MobiFlight; a bare H:name is wrapped; without
  // the module the key shows the alert.
  {
    const simC = new FakeSim({});
    const alerts = [];
    const prof = { id: 'c', fallback: true, pages: [{ name: 'P', keys: {
      0: { type: 'button', label: 'VS', press: { code: 'H:kas297b_VsButton' } },
      1: { type: 'button', label: 'RAW', press: [{ code: '1 (>B:KNOB_Inc)' }, { event: 'X' }] },
    } }] };
    const eC = new ProfileEngine({ redrawMs: 0, sim: simC, display: { image() {}, title() {}, alert: s => alerts.push(s) }, profiles: [prof], renderer: new Renderer(null), announceMs: 1, announceAircraftMs: 1 });
    eC.start(); simC.emit('connected'); simC.emit('aircraft', { title: 'X', atcModel: '', path: 'x' });
    await tick(); await tick();
    eC.keyDown(0); eC.keyUp(0);
    eC.keyDown(1); eC.keyUp(1);
    assert.deepStrictEqual(simC.codes, ['(>H:kas297b_VsButton)', '1 (>B:KNOB_Inc)']);
    assert.strictEqual(simC.sent.pop().event, 'X', 'in a list with other actions');
    simC.noModule = true;
    eC.keyDown(0); eC.keyUp(0);
    await tick();
    assert.deepStrictEqual(alerts, [0], 'no module: the key alerts');
    const { validate, codeOf } = require(path.join(pluginDir, 'plugin', 'profiles'));
    assert.strictEqual(codeOf(' B:AS1000_PFD_SOFTKEY_1_Push '), '(>B:AS1000_PFD_SOFTKEY_1_Push)');
    assert.strictEqual(codeOf('(>H:x) (>H:y)'), '(>H:x) (>H:y)', 'code as is');
    assert.throws(() => validate({ id: 'x', match: {}, pages: [{ keys: { 0: { type: 'button', press: { code: ' ' } } } }] }, 'x'), /"Run code" needs the code/);
  }

  // Matching (user, 2026-12-19): the most specific match wins, title over ATC model over folder;
  // equal ones by file order; the fallback only when nothing matches.
  {
    const { matchProfile } = require(path.join(pluginDir, 'plugin', 'profiles'));
    const glass = { id: 'a-vixxen', match: { path: ['aeroprakt-vixxen'] } };
    const analog = { id: 'b-vixxen-analog', match: { title: ['analog'] } };
    const byModel = { id: 'c-model', match: { atcModel: ['A32'] } };
    const generic = { id: 'generic', fallback: true };
    const all = [glass, analog, byModel, generic];
    const ac = title => ({ title, atcModel: 'A32', path: 'SimObjects\\Airplanes\\aeroprakt-vixxen\\aircraft.cfg' });
    assert.strictEqual(matchProfile(all, ac('Vixxen Analog Red')).id, 'b-vixxen-analog', 'title beats folder');
    assert.strictEqual(matchProfile(all, ac('Vixxen Glass')).id, 'c-model', 'ATC model beats folder');
    assert.strictEqual(matchProfile([glass, analog, generic], ac('Vixxen Glass')).id, 'a-vixxen', 'folder when nothing more specific');
    assert.strictEqual(matchProfile([generic, glass], ac('X')).id, 'a-vixxen', 'fallback only when nothing matches');
    assert.strictEqual(matchProfile(all, { title: 'C172', atcModel: 'C172', path: 'asobo' }).id, 'generic');
    const glass2 = { id: 'z-other', match: { path: ['vixxen'] } };
    assert.strictEqual(matchProfile([glass, glass2], ac('Y')).id, 'a-vixxen', 'equal matches: file order');
  }

  // Dimmers (user, 2026-10-30): cycle from a value not in the list, step with wrap, tap vs hold-to-ramp.
  {
    const sim4 = new FakeSim({ DIM: 37, DIM2: 100, DIM3: 50 });
    const prof = { id: 'd', fallback: true, pages: [{ name: 'P', keys: {
      0: { type: 'readout', read: { input: 'DIM' }, press: { cycle: [0, 25, 50, 75, 100] } },
      1: { type: 'readout', read: { input: 'DIM2' }, press: { step: 25, min: 0, max: 100, wrap: true } },
      2: { type: 'readout', read: { input: 'DIM3' }, press: { step: 25, min: 0, max: 100, wrap: true, rampMs: 15, rampStep: 10, rampDelayMs: 40 } },
    } }] };
    const e4 = new ProfileEngine({ redrawMs: 0, sim: sim4, display: { image() {}, title() {}, alert() {} }, profiles: [prof], renderer: new Renderer(null), announceMs: 1, announceAircraftMs: 1 });
    e4.start();
    sim4.emit('connected');
    sim4.emit('aircraft', { title: 'X', atcModel: '', path: 'x' });
    await new Promise(r => setTimeout(r, 30));
    for (const n of ['DIM', 'DIM2', 'DIM3']) sim4.input(n, sim4.inputValues[n]);
    e4.keyDown(0); e4.keyUp(0);
    assert.deepStrictEqual(sim4.sets.pop(), ['DIM', 50], 'cycle from 37 goes up to 50, not back to 0');
    sim4.input('DIM', 100);
    e4.keyDown(0); e4.keyUp(0);
    assert.deepStrictEqual(sim4.sets.pop(), ['DIM', 0], 'listed values still go round');
    e4.keyDown(1); e4.keyUp(1);
    assert.deepStrictEqual(sim4.sets.pop(), ['DIM2', 0], 'step at max wraps to min');
    // A tap on a ramp key: one step, on release.
    e4.keyDown(2);
    assert.strictEqual(sim4.sets.length, 0, 'nothing on key down');
    e4.keyUp(2);
    assert.deepStrictEqual(sim4.sets.pop(), ['DIM3', 75], 'tap steps once');
    // A hold: ramps by rampStep from the current value, turns back at max (wrap), stops on release.
    sim4.input('DIM3', 80);
    e4.keyDown(2);
    await new Promise(r => setTimeout(r, 140));
    e4.keyUp(2);
    const ramp = sim4.sets.filter(s => s[0] === 'DIM3').map(s => s[1]);
    assert.deepStrictEqual(ramp.slice(0, 4), [90, 100, 90, 80], `ramps up, turns back at max (${ramp})`);
    const count = sim4.sets.length;
    await new Promise(r => setTimeout(r, 50));
    assert.strictEqual(sim4.sets.length, count, 'stops when released');
  }

  // Keyboard shortcuts: a tap, or held for as long as the dock key; released on page change.
  {
    const sim5 = new FakeSim({});
    const typed = [];
    const keyboard = { tap: (k, o) => typed.push(['tap', k, o.focus]), down: (k, o) => typed.push(['down', k, o.focus]), up: k => typed.push(['up', k]) };
    const prof = { id: 'k', fallback: true, pages: [{ name: 'P', keys: {
      0: { type: 'button', label: 'TORCH', press: { keys: 'Alt+L' } },
      1: { type: 'button', label: 'PTT', press: { keys: 'Ctrl+T', whileHeld: true, focus: false } },
    } }, { name: 'Q', keys: {} }] };
    const e5 = new ProfileEngine({ redrawMs: 0, sim: sim5, display: { image() {}, title() {}, alert() {} }, profiles: [prof], renderer: new Renderer(null), keyboard, announceMs: 1, announceAircraftMs: 1 });
    e5.start();
    sim5.emit('connected');
    sim5.emit('aircraft', { title: 'X', atcModel: '', path: 'x' });
    await new Promise(r => setTimeout(r, 30));
    e5.keyDown(0); e5.keyUp(0);
    assert.deepStrictEqual(typed, [['tap', 'Alt+L', true]], 'tap, MSFS brought to the front');
    e5.keyDown(1);
    assert.deepStrictEqual(typed.pop(), ['down', 'Ctrl+T', false]);
    e5.keyUp(1);
    assert.deepStrictEqual(typed.pop(), ['up', 'Ctrl+T'], 'released with the key');
    e5.keyDown(1);
    await e5.setPage(1);
    assert.deepStrictEqual(typed.pop(), ['up', 'Ctrl+T'], 'never left held on a page change');
    const { validate } = require(path.join(pluginDir, 'plugin', 'profiles'));
    assert.throws(() => validate({ id: 'x', match: {}, pages: [{ keys: { 0: { type: 'button', press: { keys: 'Ctrl+Nope' } } } }] }, 'x'), /unknown key "Nope"/);
  }

  // Dock variables (user, 2026-10-30): a stopwatch on sim time, kept across restarts; keypads.
  {
    const { DockVars } = require(path.join(pluginDir, 'plugin', 'dockvars'));
    const sim6 = new FakeSim({});
    sim6.simvars = { 'TRANSPONDER CODE:1': 1200 };
    let saved = null;
    const dv = new DockVars({ save: s => { saved = JSON.parse(JSON.stringify(s)); }, saveEveryMs: 0 });
    const imgs = new Map();
    const prof = { id: 'dv', fallback: true, pages: [{ name: 'P', keys: {
      0: { type: 'readout', label: 'TIMER', read: { timer: 'T1' }, format: 'duration' },
      1: { type: 'button', label: 'START', press: { timer: 'T1' } },
      2: { type: 'button', label: 'RESET', press: { timer: 'T1', action: 'reset' } },
      3: { type: 'switch', label: 'RUN', read: { timer: 'T1', part: 'running' }, states: { 1: 'on' } },
      4: { type: 'readout', label: 'XPDR', read: { var: 'TRANSPONDER CODE:1', unit: 'number' }, pad: 4, press: { keypad: 'xpdr' } },
      5: { type: 'button', label: 'COM1', press: { keypad: { preset: 'com1' } } },
      6: { type: 'button', label: 'ALL IN ONE', press: { timer: 'T2', action: 'toggle', holdReset: true, holdMs: 40 } },
      7: { type: 'readout', label: 'T2', read: { timer: 'T2' }, format: 'duration' },
    } }] };
    const e6 = new ProfileEngine({ redrawMs: 0, sim: sim6, display: { image: (s, u) => imgs.set(s, u), title() {}, alert() {} }, profiles: [prof], renderer: new Renderer(null), dockVars: dv, announceMs: 1, announceAircraftMs: 1 });
    e6.start();
    sim6.emit('connected');
    sim6.emit('aircraft', { title: 'X', atcModel: '', path: 'x' });
    await new Promise(r => setTimeout(r, 30));
    sim6.simvar('TRANSPONDER CODE:1', 1200);
    const simTime = s => sim6.simvar('SIMULATION TIME', s);
    simTime(100);
    assert.match(text(imgs.get(0)), /aria-label="0:00"/);
    e6.keyDown(1); e6.keyUp(1);
    assert.match(text(imgs.get(3)), /#b8f01c/, 'running shows on a switch');
    simTime(101.5); simTime(140); simTime(165);
    assert.match(text(imgs.get(0)), /aria-label="1:05"/, 'counts sim time');
    simTime(165); // paused: sim time stands still
    simTime(9000); // a jump (new flight, time change) is not counted
    simTime(9010);
    assert.match(text(imgs.get(0)), /aria-label="1:15"/);
    assert.deepStrictEqual(saved, { timers: { T1: { running: true, elapsed: 75 } } }, 'saved');
    // A restart: a new DockVars from the saved state carries on.
    const dv2 = new DockVars({ load: () => saved });
    assert.strictEqual(dv2.value({ timer: 'T1' }), 75);
    assert.strictEqual(dv2.value({ timer: 'T1', part: 'running' }), 1);
    dv2.simTime(5); dv2.simTime(3605);
    assert.strictEqual(dv2.value({ timer: 'T1' }), 75, 'a 3600 s step is a jump, not counted');
    dv2.simTime(3610);
    assert.strictEqual(formatValue({ format: 'duration' }, dv2.value({ timer: 'T1' }) + 3600), '1:01:20', 'H:MM:SS from an hour');
    e6.keyDown(1); e6.keyUp(1);
    simTime(9020);
    assert.match(text(imgs.get(0)), /aria-label="1:15"/, 'stopped');
    e6.keyDown(2); e6.keyUp(2);
    assert.match(text(imgs.get(0)), /aria-label="0:00"/, 'reset');
    // Any pause (Pause_EX1; active pause included) holds every stopwatch (user test, 2026-10-30).
    e6.keyDown(1); e6.keyUp(1);
    simTime(9030);
    sim6.emit('pause', 4);
    simTime(9040); simTime(9050);
    sim6.emit('pause', 0);
    simTime(9055);
    assert.match(text(imgs.get(0)), /aria-label="0:15"/, '10 s before the pause and 5 s after; the 20 s paused not counted');
    e6.keyDown(1); e6.keyUp(1);
    e6.keyDown(2); e6.keyUp(2);
    // One key: a tap starts / stops it, holding resets it (user, 2026-10-30).
    e6.keyDown(6);
    assert.strictEqual(dv.value({ timer: 'T2', part: 'running' }), 0, 'nothing on key down');
    e6.keyUp(6);
    assert.strictEqual(dv.value({ timer: 'T2', part: 'running' }), 1, 'a tap starts it');
    simTime(9060); simTime(9070);
    assert.match(text(imgs.get(7)), /aria-label="0:15"/);
    e6.keyDown(6);
    await new Promise(r => setTimeout(r, 70));
    e6.keyUp(6);
    assert.match(text(imgs.get(7)), /aria-label="0:00"/, 'holding resets it');
    assert.strictEqual(dv.value({ timer: 'T2', part: 'running' }), 0, 'and stops it');
    e6.keyDown(6); e6.keyUp(6);
    assert.strictEqual(dv.value({ timer: 'T2', part: 'running' }), 1, 'a tap starts it again');
    e6.keyDown(6); e6.keyUp(6);

    // Keypad: XPDR, octal, sent as soon as 4 digits are in (BCD), then the page is back. The
    // built-in layout (the user's, 2026-12-05): 1 2 3 typed ENT / 4 5 6 title CANCEL / 7 8 9 0 DEL.
    e6.keyDown(4); e6.keyUp(4);
    assert.match(text(imgs.get(8)), /aria-label="XPDR".*aria-label="1200"/s, 'title with the value now');
    assert.doesNotMatch(text(imgs.get(8)), /now 1200/, 'just the value (user, 2026-10-30)');
    assert.match(text(imgs.get(12)), /aria-label="VFR"/, 'the 9 is VFR on a transponder');
    assert.match(text(imgs.get(3)), /aria-label="____"/);
    const digit = d => { const s = { 1: 0, 2: 1, 3: 2, 4: 5, 5: 6, 6: 7, 7: 10, 8: 11, 9: 12, 0: 13 }[d]; e6.keyDown(s); e6.keyUp(s); };
    digit(7); digit(8); digit(7);
    assert.match(text(imgs.get(3)), /aria-label="77__"/, '8 is not an octal digit');
    assert.match(text(imgs.get(11)), /#3a3f47/, '8 dimmed');
    digit(0); digit(0);
    assert.deepStrictEqual(sim6.sent.pop(), { event: 'XPNDR_SET', value: 0x7700 }, 'BCD');
    // VFR: sets the VFR code (1200) at once, whatever was typed.
    e6.keyDown(4); e6.keyUp(4);
    digit(4);
    e6.keyDown(12); e6.keyUp(12);
    assert.deepStrictEqual(sim6.sent.pop(), { event: 'XPNDR_SET', value: 0x1200 }, 'VFR');
    assert.match(text(imgs.get(4)), /aria-label="XPDR"/, 'page back after VFR');
    assert.match(text(imgs.get(4)), /aria-label="XPDR"/, 'page back');
    // COM: typed partly, ENT fills the rest with zeros; DEL removes the last digit.
    e6.keyDown(5); e6.keyUp(5);
    assert.match(text(imgs.get(12)), /aria-label="9"/, 'a 9 on COM');
    digit(1); digit(2); digit(4); digit(9);
    e6.keyDown(14); e6.keyUp(14); // DEL
    digit(8);
    assert.match(text(imgs.get(3)), /aria-label="124\.8__"/);
    e6.keyDown(4); e6.keyUp(4); // ENT
    assert.deepStrictEqual(sim6.sent.pop(), { event: 'COM_STBY_RADIO_SET_HZ', value: 124800000 });
    // CANCEL and the round buttons close without sending.
    const sentBefore = sim6.sent.length;
    e6.keyDown(5); digit(1); e6.keyDown(9); e6.keyUp(9); // CANCEL
    e6.keyDown(5); e6.keyUp(5); e6.keyDown(16); e6.keyUp(16);
    assert.strictEqual(sim6.sent.length, sentBefore, 'nothing sent');
    assert.match(text(imgs.get(5)), /aria-label="COM1"/, 'page back');
    assert.strictEqual(e6.keypadImages('xpdr').length, 15);
    // A layout of your own (user, 2026-10-30): one for every keypad. Phone-style digits, CLR,
    // a label on ENT, a face on CANCEL; keys without a role do nothing.
    const kpm = require(path.join(pluginDir, 'plugin', 'keypad'));
    const layout = {
      0: { type: 'keypad', role: 'typed' }, 1: { type: 'keypad', role: 'title' }, 2: { type: 'keypad', role: 'clr' },
      3: { type: 'keypad', role: 'cancel', face: { layers: [{ kind: 'value', size: 30 }] } }, 4: { type: 'keypad', role: 'ent', label: 'SET' },
      5: { type: 'keypad', role: 'digit', digit: '1' }, 6: { type: 'keypad', role: 'digit', digit: '2' }, 7: { type: 'keypad', role: 'digit', digit: '3' },
      8: { type: 'keypad', role: 'digit', digit: '0' }, 9: { type: 'decor', label: 'ART' },
      10: { type: 'keypad', role: 'digit', digit: '4' }, 11: { type: 'keypad', role: 'digit', digit: '5' }, 12: { type: 'keypad', role: 'digit', digit: '6' },
      13: { type: 'keypad', role: 'digit', digit: '7' }, 14: { type: 'keypad', role: 'digit', digit: '8' },
    };
    assert.deepStrictEqual(kpm.layoutProblems(layout), ['no key for digit 9']);
    e6.setKeypadLayout(layout);
    e6.keyDown(4); e6.keyUp(4); // the XPDR key opens it
    assert.match(text(imgs.get(4)), /aria-label="SET"/, 'ENT with its own label');
    assert.match(text(imgs.get(4)), /#3a3f47/, 'dimmed until a digit is typed');
    assert.match(text(imgs.get(3)), /aria-label="CANCEL"/, 'a face shows the role\'s text');
    assert.match(text(imgs.get(9)), /aria-label="ART"/, 'decorative key');
    const press = s => { e6.keyDown(s); e6.keyUp(s); };
    press(5); press(8); press(9);
    assert.match(text(imgs.get(0)), /aria-label="10__"/, 'digits from the layout; the decorative key does nothing');
    press(2); // CLR
    assert.match(text(imgs.get(0)), /aria-label="____"/);
    press(10); press(11); press(12); press(13);
    assert.deepStrictEqual(sim6.sent.pop(), { event: 'XPNDR_SET', value: 0x4567 });
    e6.setKeypadLayout(null);
    assert.strictEqual(e6.keypadLayout, kpm.DEFAULT_LAYOUT, 'back to the built-in layout');
    // A different pathway on a preset replaces its target; encode and scale come from the preset.
    const spec = kpm.keypadSpec({ preset: 'com1', apply: { var: 'COM STANDBY FREQUENCY:1', unit: 'MHz', scale: 1 } });
    assert.deepStrictEqual(spec.apply, { var: 'COM STANDBY FREQUENCY:1', unit: 'MHz', scale: 1 });
    assert.strictEqual(e6.applyKeypad(spec, '1228'), 122.8);
    assert.deepStrictEqual(sim6.varSets.pop(), ['COM STANDBY FREQUENCY:1', 122.8]);
    assert.deepStrictEqual(kpm.keypadSpec({ preset: 'xpdr', apply: { input: 'XPDR_CODE' } }).apply, { input: 'XPDR_CODE', encode: 'bcd16' });
    assert.strictEqual(kpm.keypadSpec({ preset: 'xpdr', vfr: '7000' }).vfr, '7000', 'Europe');
    assert.throws(() => kpm.keypadSpec({ preset: 'xpdr', vfr: '1290' }), /0-7 only/);
    assert.ok(!kpm.isVfrKey({ type: 'keypad', role: 'digit', digit: '9', vfr: false }, kpm.keypadSpec('xpdr')), 'a 9 told not to be VFR');
    const { validate } = require(path.join(pluginDir, 'plugin', 'profiles'));
    assert.throws(() => validate({ id: 'x', match: {}, pages: [{ keys: { 0: { type: 'button', press: { keypad: { digits: 3 } } } } }] }, 'x'), /somewhere to set/);
    assert.throws(() => validate({ id: 'x', match: {}, pages: [{ keys: { 0: { type: 'button', press: { timer: 'T1', action: 'lap' } } } }] }, 'x'), /stopwatch action/);
    validate({ id: 'x', match: {}, pages: [prof.pages[0]] }, 'x');
  }

  // Fast-changing simvars (LOCAL TIME, RPM) redraw at most every redrawMs: the first change at
  // once, the last one never lost (review 2026-10-30).
  {
    const sim7 = new FakeSim({});
    const draws = [];
    const prof = { id: 'f', fallback: true, pages: [{ name: 'P', keys: { 0: { type: 'readout', label: 'RPM', read: { var: 'RPM', unit: 'rpm' } } } }] };
    const e7 = new ProfileEngine({ sim: sim7, display: { image: (s, u) => { if (s === 0) draws.push(decodeURIComponent(u)); }, title() {}, alert() {} }, profiles: [prof], renderer: new Renderer(null), redrawMs: 60, announceMs: 1, announceAircraftMs: 1 });
    e7.start();
    sim7.emit('connected');
    sim7.emit('aircraft', { title: 'X', atcModel: '', path: 'x' });
    await new Promise(r => setTimeout(r, 30));
    draws.length = 0;
    for (let i = 1; i <= 20; i++) sim7.simvar('RPM', 2000 + i);
    assert.strictEqual(draws.length, 1, 'first change drawn at once, the rest held back');
    assert.match(draws[0], /aria-label="2001"/);
    await new Promise(r => setTimeout(r, 90));
    assert.strictEqual(draws.length, 2, 'one more draw after the window');
    assert.match(draws[1], /aria-label="2020"/, 'with the latest value');
    sim7.simvar('RPM', 2020);
    await new Promise(r => setTimeout(r, 90));
    assert.strictEqual(draws.length, 2, 'an unchanged value is not redrawn');
  }

  // A ramp held at the end it is already at turns back at once with wrap (review 2026-10-30).
  {
    const sim8 = new FakeSim({ DIM: 100 });
    const prof = { id: 'r', fallback: true, pages: [{ name: 'P', keys: { 0: { type: 'readout', read: { input: 'DIM' }, press: { step: 25, min: 0, max: 100, wrap: true, rampMs: 15, rampStep: 10, rampDelayMs: 20 } } } }] };
    const e8 = new ProfileEngine({ redrawMs: 0, sim: sim8, display: { image() {}, title() {}, alert() {} }, profiles: [prof], renderer: new Renderer(null), announceMs: 1, announceAircraftMs: 1 });
    e8.start();
    sim8.emit('connected');
    sim8.emit('aircraft', { title: 'X', atcModel: '', path: 'x' });
    await new Promise(r => setTimeout(r, 30));
    sim8.input('DIM', 100);
    e8.keyDown(0);
    await new Promise(r => setTimeout(r, 60));
    e8.keyUp(0);
    assert.deepStrictEqual(sim8.sets.map(s => s[1]).slice(0, 2), [90, 80], `from 100 it ramps down (${sim8.sets.map(s => s[1])})`);
    // Without wrap, a ramp held at its end sends nothing and stops.
    sim8.sets.length = 0;
    prof.pages[0].keys[0] = { ...prof.pages[0].keys[0], press: { ...prof.pages[0].keys[0].press, wrap: false } };
    e8.keyDown(0);
    await new Promise(r => setTimeout(r, 80));
    assert.strictEqual(e8.holdTimers.size, 0, 'stopped at the end, not ticking');
    e8.keyUp(0);
    assert.deepStrictEqual(sim8.sets, [], 'nothing sent');
  }
  // Sends × (user test 2026-11-01, DA62 panel light: reads 0-100, set 0-1): steps and limits in
  // the units read, the value sent scaled, on a tap and on a ramp.
  {
    const { validate } = require(path.join(pluginDir, 'plugin', 'profiles'));
    const sim9 = new FakeSim({ DIM: 50 });
    const press = { tap: { step: 10, min: 0, max: 100, wrap: true, scale: 0.01 }, hold: { step: 5, min: 0, max: 100, wrap: true, repeatMs: 20, scale: 0.01 }, holdMs: 30 };
    const prof = { id: 's', fallback: true, pages: [{ name: 'P', keys: { 0: { type: 'rotary', read: { input: 'DIM' }, press } } }] };
    assert.doesNotThrow(() => validate(prof, 's.json'));
    assert.throws(() => validate({ ...prof, pages: [{ keys: { 0: { type: 'rotary', read: { input: 'DIM' }, press: { step: 1, scale: 0 } } } }] }, 'bad.json'), /sends ×/);
    const e9 = new ProfileEngine({ redrawMs: 0, sim: sim9, display: { image() {}, title() {}, alert() {} }, profiles: [prof], renderer: new Renderer(null), announceMs: 1, announceAircraftMs: 1 });
    e9.start();
    sim9.emit('connected');
    sim9.emit('aircraft', { title: 'X', atcModel: '', path: 'x' });
    await new Promise(r => setTimeout(r, 30));
    sim9.input('DIM', 50);
    e9.keyDown(0); e9.keyUp(0);
    assert.deepStrictEqual(sim9.sets.splice(0), [['DIM', 0.6]], 'a tap from 50 sends 0.6');
    sim9.input('DIM', 100);
    e9.keyDown(0); e9.keyUp(0);
    assert.deepStrictEqual(sim9.sets.splice(0), [['DIM', 0]], 'wraps at 100 (read units)');
    sim9.input('DIM', 50);
    e9.keyDown(0);
    await new Promise(r => setTimeout(r, 70));
    e9.keyUp(0);
    const sent = sim9.sets.splice(0).map(x => x[1]);
    assert.deepStrictEqual(sent.slice(0, 2), [0.55, 0.6], `a hold ramps in scaled values (${sent})`);
  }
  // A step on an input event the key does not show steps from that input's own value (user report
  // 2026-11-03, XCub AUTOPILOT_VS_SELECTOR stepped by a button showing the vertical speed).
  {
    const simW = new FakeSim({ WHEEL: 40 });
    simW.simvars = simW.simvars || {};
    const prof = { id: 'w', fallback: true, pages: [{ name: 'P', keys: {
      0: { type: 'button', label: 'VS UP', read: { var: 'VERTICAL SPEED', unit: 'feet per minute' }, press: { step: 10, min: 0, max: 350, wrap: true, input: 'WHEEL' } },
    } }] };
    const eW = new ProfileEngine({ redrawMs: 0, sim: simW, display: { image() {}, title() {}, alert() {} }, profiles: [prof], renderer: new Renderer(null), announceMs: 1, announceAircraftMs: 1 });
    eW.start();
    simW.emit('connected');
    simW.emit('aircraft', { title: 'X', atcModel: '', path: 'x' });
    await new Promise(r => setTimeout(r, 30));
    assert.ok(eW.watches.has('input:WHEEL'), 'the stepped input is watched');
    eW.keyDown(0); eW.keyUp(0);
    assert.deepStrictEqual(simW.sets.splice(0), [['WHEEL', 50]], 'from the wheel\'s 40, not the key\'s value');
    simW.input('WHEEL', 350);
    eW.keyDown(0); eW.keyUp(0);
    assert.deepStrictEqual(simW.sets.splice(0), [['WHEEL', 0]], 'wraps at 350');
  }
  // Sim event with On release (user, 2026-11-25): SET_STARTER1_HELD 1 while held, 0 when let go.
  {
    const simE = new FakeSim({});
    const prof = { id: 'e', fallback: true, pages: [{ name: 'P', keys: {
      0: { type: 'button', label: 'START', press: { event: 'SET_STARTER1_HELD', value: 1, release: 0 } },
      1: { type: 'button', label: 'SWAP', press: { event: 'COM_STBY_RADIO_SWAP' } },
    } }] };
    const eE = new ProfileEngine({ redrawMs: 0, sim: simE, display: { image() {}, title() {}, alert() {} }, profiles: [prof], renderer: new Renderer(null), announceMs: 1, announceAircraftMs: 1 });
    eE.start();
    simE.emit('connected');
    simE.emit('aircraft', { title: 'X', atcModel: '', path: 'x' });
    await new Promise(r => setTimeout(r, 30));
    eE.keyDown(0);
    assert.deepStrictEqual(simE.sent.splice(0), [{ event: 'SET_STARTER1_HELD', value: 1 }], 'on press');
    eE.keyUp(0);
    assert.deepStrictEqual(simE.sent.splice(0), [{ event: 'SET_STARTER1_HELD', value: 0 }], 'on release');
    eE.keyDown(1); eE.keyUp(1);
    assert.deepStrictEqual(simE.sent.splice(0), [{ event: 'COM_STBY_RADIO_SWAP', value: 0 }], 'without On release: nothing when let go');
    // Several values (user, 2026-12-01), e.g. Black Square's cabin lights.
    const { validate } = require(path.join(pluginDir, 'plugin', 'profiles'));
    prof.pages[0].keys[2] = { type: 'button', label: 'CABIN', press: { event: 'ELECTRICAL_BUS_TO_BATTERY_CONNECTION_TOGGLE', value: [16, 2] } };
    eE.setProfiles([prof]);
    await new Promise(r => setTimeout(r, 30));
    eE.keyDown(2); eE.keyUp(2);
    assert.deepStrictEqual(simE.sent.splice(0), [{ event: 'ELECTRICAL_BUS_TO_BATTERY_CONNECTION_TOGGLE', value: [16, 2] }]);
    assert.doesNotThrow(() => validate(prof, 'e.json'));
    assert.throws(() => validate({ ...prof, pages: [{ keys: { 0: { type: 'button', press: { event: 'X', value: [1, 2, 3, 4, 5, 6] } } } }] }, 'bad.json'), /up to five/);
  }
  // A spring-loaded hold action sends its On release when let go (user report 2026-11-30).
  {
    const simH = new FakeSim({});
    const prof = { id: 'h', fallback: true, pages: [{ name: 'P', keys: {
      0: { type: 'switch', label: 'DEICE', press: { tap: { cycle: [0, 1], var: { var: 'L:DEICE', unit: 'number' } }, hold: { hold: 2, release: 0, var: { var: 'L:DEICE', unit: 'number' } }, holdMs: 30 } },
    } }] };
    const eH = new ProfileEngine({ redrawMs: 0, sim: simH, display: { image() {}, title() {}, alert() {} }, profiles: [prof], renderer: new Renderer(null), announceMs: 1, announceAircraftMs: 1 });
    eH.start();
    simH.emit('connected');
    simH.emit('aircraft', { title: 'X', atcModel: '', path: 'x' });
    await new Promise(r => setTimeout(r, 30));
    eH.keyDown(0); await new Promise(r => setTimeout(r, 60)); eH.keyUp(0);
    assert.deepStrictEqual((simH.varSets || []).map(x => x[1]), [2, 0], 'held at 2, back to 0 on release');
  }
  // Sim paused (user, 2026-11-01): 1 in any pause, from Pause_EX1; unknown until reported.
  {
    const { validate } = require(path.join(pluginDir, 'plugin', 'profiles'));
    const simP = new FakeSim({});
    const prof = { id: 'p', fallback: true, pages: [{ name: 'P', keys: { 0: { type: 'switch', label: 'PAUSE', read: { sim: 'paused' }, states: { 0: 'off', 1: 'on' }, press: { keys: 'Pause' } } } }] };
    assert.doesNotThrow(() => validate(prof, 'p.json'));
    assert.throws(() => validate({ ...prof, pages: [{ keys: { 0: { type: 'readout', read: { sim: 'frozen' } } } }] }, 'bad.json'), /sim state must be one of paused/);
    const eP = new ProfileEngine({ redrawMs: 0, sim: simP, display: { image() {}, title() {}, alert() {} }, profiles: [prof], renderer: new Renderer(null), announceMs: 1, announceAircraftMs: 1 });
    eP.start();
    simP.emit('connected');
    simP.emit('aircraft', { title: 'X', atcModel: '', path: 'x' });
    await new Promise(r => setTimeout(r, 30));
    const w = () => eP.watches.get('sim:paused');
    assert.ok(w(), 'watched on its page');
    assert.strictEqual(w().value, undefined, 'unknown until the sim reports a pause change');
    simP.emit('pause', 4); // active pause
    assert.strictEqual(w().value, 1);
    simP.emit('pause', 1); // menu
    assert.strictEqual(w().value, 1);
    simP.emit('pause', 0);
    assert.strictEqual(w().value, 0);
    simP.emit('pause', 2); // the pause key
    assert.strictEqual(w().value, 1);
    simP.emit('disconnected');
    assert.deepStrictEqual(eP.simStates, {}, 'forgotten when the sim goes');
  }
  // A press that only dismissed an announcement, whose release never came (the dock went away),
  // does not eat the next press's release: a held START must still be let go (review 2026-10-30).
  {
    const sim9 = new FakeSim({ MAG: 3 });
    const prof = { id: 'h', fallback: true, pages: [{ name: 'P', keys: { 0: { type: 'button', read: { input: 'MAG' }, press: { hold: 4, release: 3 } } } }] };
    const e9 = new ProfileEngine({ redrawMs: 0, sim: sim9, display: { image() {}, title() {}, alert() {} }, profiles: [prof], renderer: new Renderer(null), announceMs: 1, announceAircraftMs: 1 });
    e9.start();
    sim9.emit('connected');
    sim9.emit('aircraft', { title: 'X', atcModel: '', path: 'x' });
    await new Promise(r => setTimeout(r, 30));
    e9._showScene({ rows: { 1: 'P' } }, 5000);
    e9.keyDown(0); // dismisses the announcement; its release is lost
    e9.keyDown(0);
    e9.keyUp(0);
    assert.deepStrictEqual(sim9.sets, [['MAG', 4], ['MAG', 3]], 'held, then released');
  }

  // Units around values, and the separator.
  assert.strictEqual(formatValue({ suffix: '%' }, 75), '75%');
  assert.strictEqual(formatValue({ suffix: 'RPM' }, 2400), '2400 RPM');
  assert.strictEqual(formatValue({ prefix: 'QNH', decimals: 0 }, 1013.2), 'QNH 1013');
  assert.strictEqual(formatValue({ suffix: '%', text: { 0: 'OFF' } }, 0), 'OFF', 'no unit on value words');
  assert.strictEqual(formatValue({ suffix: '%' }, undefined), '---');
  {
    const sep = text(engine.keyImage({ type: 'readout', label: 'SET\nALTIMETER', read: { var: 'X', unit: 'mb' }, separator: true }, 1011));
    assert.match(sep, /<rect x="40\.0" y="[\d.]+" width="64" height="7" rx="3\.5" fill="#4fc3f7"\/>/, 'separator line');
    assert.match(sep, /aria-label="1011"/);
    const layer = text(engine.keyImage({ type: 'button', face: { layers: [{ kind: 'separator', y: 80, w: 100, color: '#ff0000' }] } }));
    assert.match(layer, /<rect x="22\.0" y="76\.5" width="100" height="7" rx="3\.5" fill="#ff0000"\/>/, 'separator layer');
    const unitLayer = text(engine.keyImage({ type: 'readout', read: { var: 'X', unit: 'n' }, suffix: '%', face: { layers: [{ kind: 'value' }, { kind: 'value', read: { var: 'Y', unit: 'n' }, suffix: 'RPM' }] } }, 40, null, () => 2400));
    assert.match(unitLayer, /aria-label="40%".*aria-label="2400 RPM"/s, 'value layers: the key\'s unit, or their own');
  }

  // ---------- key editor redesign (user schema, 2026-11-01) ----------
  {
    const { migrateKey } = require(path.join(pluginDir, 'plugin', 'migrate'));
    const { validate } = require(path.join(pluginDir, 'plugin', 'profiles'));
    // Migration: hold-to-ramp and hold-to-reset become tap / hold; a dimmer readout a Rotary.
    assert.deepStrictEqual(migrateKey({ type: 'readout', read: { input: 'D' }, press: { step: 25, min: 0, max: 100, wrap: true, rampMs: 100, rampStep: 5 } }),
      { type: 'rotary', read: { input: 'D' }, press: { tap: { step: 25, min: 0, max: 100, wrap: true }, hold: { step: 5, min: 0, max: 100, wrap: true, repeatMs: 100 }, holdMs: 400 } });
    assert.deepStrictEqual(migrateKey({ type: 'readout', read: { timer: 'T1' }, press: { timer: 'T1', action: 'toggle', holdReset: true } }).press,
      { tap: { timer: 'T1', action: 'toggle' }, hold: [{ timer: 'T1', action: 'stop' }, { timer: 'T1', action: 'reset' }], holdMs: 1000 });
    const m = migrateKey({ type: 'armable', read: { var: 'A', unit: 'bool' }, armed: { var: 'B', unit: 'bool' }, armedIs: 2, sublabels: { armed: 'ARM' }, valueFaces: { armed: { layers: [] } }, otherwise: 'off' });
    assert.deepStrictEqual(m.logic, { steps: [{ when: [{ read: { var: 'A', unit: 'bool' } }], look: 'on' }, { when: [{ read: { var: 'B', unit: 'bool' }, is: 2 }], look: 'armed', sublabel: 'ARM' }], otherwise: { look: 'off' } });
    assert.deepStrictEqual([m.type, m.armed, m.sublabels, m.valueFaces, Object.keys(m.logicFaces)], ['readout', undefined, undefined, undefined, ['1']]);
    const unchanged = { type: 'switch', read: { input: 'X' }, press: { cycle: [0, 1] } };
    assert.deepStrictEqual(migrateKey(unchanged), unchanged, 'current keys untouched');
    // validate returns the current model.
    assert.strictEqual(validate({ id: 'x', match: {}, pages: [{ keys: { 0: { type: 'armable', read: { var: 'A', unit: 'bool' }, armed: { var: 'B', unit: 'bool' } } } }] }, 'x').pages[0].keys[0].type, 'readout');

    // Readout state logic with any number of steps; faces per step; a Rotary draws like a readout.
    const ann = { type: 'readout', label: 'GEN', read: { var: 'V', unit: 'number' }, logic: { steps: [
      { when: [{ read: { var: 'W', unit: 'bool' } }], look: 'off', sublabel: 'WARN' },
      { when: [{ read: { var: 'V', unit: 'number' }, is: 2 }, { read: { var: 'V', unit: 'number' }, is: 3 }], look: 'armed', sublabel: 'LOW' },
      { when: [{ read: { var: 'V', unit: 'number' }, is: 4 }], look: 'on', sublabel: 'OK' },
    ], otherwise: { look: 'clear', sublabel: 'OFF' } }, logicFaces: { 2: { layers: [{ kind: 'text', text: 'ALL GOOD' }] } } };
    const show = (v, w) => text(engine.keyImage(ann, v, null, s => (s.var === 'W' ? w : s.var === 'V' ? v : undefined)));
    assert.match(show(4, 1), /fill="#f0204c".*/s, 'step 1 wins over later ones');
    assert.match(show(4, 1), /aria-label="WARN"/);
    assert.match(show(3, 0), /fill="#ffffff"/, 'any condition of a step');
    assert.match(show(3, 0), /aria-label="LOW"/);
    assert.match(show(4, 0), /aria-label="ALL GOOD"/, 'face for step 3');
    assert.match(show(9, 0), /aria-label="OFF"/, 'otherwise');
    assert.match(show(undefined, undefined), /fill="none"/, 'nothing known yet');
    assert.match(text(engine.keyImage(ann, 'step 2')), /aria-label="LOW"/, 'the editor previews a step');
    assert.deepStrictEqual(keySources(ann).map(s => s.var), ['V', 'W'], 'every condition source watched, once each');
    assert.match(text(engine.keyImage({ type: 'rotary', label: 'CABIN', read: { input: 'D' }, suffix: '%' }, 40)), /aria-label="40%"/, 'rotary draws like a readout');

    // Tap / hold on the dock.
    const simA = new FakeSim({ X: 0, D: 50 });
    const kprof = { id: 'th', fallback: true, pages: [{ name: 'P', keys: {
      0: { type: 'switch', read: { input: 'X' }, press: { tap: { cycle: [0, 1] }, hold: { set: 2 }, holdMs: 40 } },
      1: { type: 'button', read: { input: 'X' }, press: { tap: { set: 7 } } },
      2: { type: 'button', press: [{ event: 'A' }, { event: 'B' }] },
      3: { type: 'button', press: { tap: { event: 'TAP' }, hold: { event: 'AGAIN', repeatMs: 15 }, holdMs: 30 } },
      4: { type: 'rotary', read: { input: 'D' }, press: { tap: { step: 25, min: 0, max: 100 }, hold: { step: -10, min: 0, max: 100, repeatMs: 15 }, holdMs: 30 } },
    } }, { name: 'Q', keys: { 0: { type: 'readout', label: 'XPDR', read: { var: 'C', unit: 'number' }, press: { tap: { keypad: 'xpdr' } } } } }] };
    const imgsA = new Map();
    const eA = new ProfileEngine({ redrawMs: 0, sim: simA, display: { image: (s, u) => imgsA.set(s, u), title() {}, alert() {} }, profiles: [kprof], renderer: new Renderer(null), announceMs: 1, announceAircraftMs: 1 });
    eA.start();
    simA.emit('connected');
    simA.emit('aircraft', { title: 'X', atcModel: '', path: 'x' });
    await new Promise(r => setTimeout(r, 30));
    eA.keyDown(0);
    assert.strictEqual(simA.sets.length, 0, 'with a hold action, a tap waits for the release');
    eA.keyUp(0);
    assert.deepStrictEqual(simA.sets.pop(), ['X', 1], 'tap');
    eA.keyDown(0);
    await new Promise(r => setTimeout(r, 70));
    eA.keyUp(0);
    assert.deepStrictEqual(simA.sets, [['X', 2]], 'hold, and no tap after it');
    simA.sets.length = 0;
    eA.keyDown(1);
    assert.deepStrictEqual(simA.sets.pop(), ['X', 7], 'without a hold action the tap acts at once');
    eA.keyUp(1);
    eA.keyDown(2); eA.keyUp(2);
    assert.deepStrictEqual(simA.sent.splice(0).map(s => s.event), ['A', 'B'], 'a list of actions, in order');
    eA.keyDown(3);
    await new Promise(r => setTimeout(r, 80));
    eA.keyUp(3);
    const again = simA.sent.splice(0).map(s => s.event);
    assert.ok(again.length >= 3 && again.every(e => e === 'AGAIN'), `a repeating hold (${again})`);
    simA.input('D', 50);
    eA.keyDown(4);
    await new Promise(r => setTimeout(r, 55));
    eA.keyUp(4);
    const ramp = simA.sets.splice(0).map(s => s[1]);
    assert.deepStrictEqual(ramp.slice(0, 2), [40, 30], `a repeating step ramps down from the value (${ramp})`);

    // Preview mode: siloed from the sim (user, 2026-11-01).
    simA.sets.length = 0; simA.sent.length = 0;
    const other = { id: 'pv', name: 'Preview me', match: { title: ['nothing'] }, pages: kprof.pages };
    eA.startPreview({ profile: other, pageIndex: 0, values: { 0: { 0: 1, 4: 75 }, 1: { 0: 1200 } } });
    assert.match(text(imgsA.get(4)), /aria-label="75"/, 'preview values');
    eA.keyDown(1); eA.keyUp(1);
    eA.keyDown(0); await new Promise(r => setTimeout(r, 60)); eA.keyUp(0);
    assert.deepStrictEqual([simA.sets, simA.sent], [[], []], 'nothing reaches the sim');
    eA.keyDown(17); eA.keyUp(17);
    assert.match(text(imgsA.get(0)), /aria-label="XPDR"/, 'the round buttons page through the previewed profile');
    eA.keyDown(0); eA.keyUp(0);
    assert.match(text(imgsA.get(9)), /aria-label="CANCEL"/, 'a keypad shows');
    assert.match(text(imgsA.get(8)), /aria-label="1200"/, 'with the preview value');
    for (const s of [0, 1, 2, 13]) { eA.keyDown(s); eA.keyUp(s); } // 1 2 3 0
    assert.deepStrictEqual(simA.sent, [], 'and ENT sends nothing');
    simA.emit('aircraft', { title: 'Y', atcModel: '', path: 'y' });
    await new Promise(r => setTimeout(r, 30));
    assert.match(text(imgsA.get(0)), /aria-label="XPDR"/, 'the sim cannot take over the preview');
    eA.stopPreview();
    assert.doesNotMatch(text(imgsA.get(0)), /aria-label="XPDR"/, 'back to the dock as the sim has it');

    // Validation of the new forms.
    assert.throws(() => validate({ id: 'x', match: {}, pages: [{ keys: { 0: { type: 'readout' } } }] }, 'x'), /needs a source or state logic/);
    assert.throws(() => validate({ id: 'x', match: {}, pages: [{ keys: { 0: { type: 'button', press: { tap: { event: '' } } } } }] }, 'x'), /tap: "Send a sim event" needs/);
    assert.throws(() => validate({ id: 'x', match: {}, pages: [{ keys: { 0: { type: 'button', press: { hold: [{ timer: 'T', action: 'lap' }] } } } }] }, 'x'), /hold: action 1: stopwatch action/);
    validate({ id: 'x', match: {}, pages: [{ keys: { 0: kprof.pages[0].keys[0], 1: kprof.pages[0].keys[1], 2: kprof.pages[0].keys[2] } }, kprof.pages[1], { keys: { 0: ann } }] }, 'x');
  }

  console.log('engine: PASS');
})().catch(e => { console.error('engine: FAIL', e); process.exitCode = 1; });
