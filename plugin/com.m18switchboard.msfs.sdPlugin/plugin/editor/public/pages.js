// Switchboard editor: Profile settings, page tabs (and the keypad layout tab), the dock picture.
// Classic script sharing the page's globals with the other editor scripts (index.html order).

'use strict';

// ---------- profile settings ----------

function renderSettings() {
  const p = S.profile;
  $('#pId').value = p.id || '';
  $('#pName').value = p.name || '';
  $('#pBanner1').value = (p.banner || [])[0] || '';
  $('#pBanner2').value = (p.banner || [])[1] || '';
  $('#pFallback').checked = !!p.fallback;
  $('#matchFields').disabled = !!p.fallback;
  const m = p.match || {};
  $('#mPath').value = (m.path || []).join('\n');
  $('#mTitle').value = (m.title || []).join('\n');
  $('#mAtc').value = (m.atcModel || []).join('\n');
  // Matching by file path is enough (user, 2026-11-17): title and ATC model only show for a
  // profile that already uses them, so they can be seen and cleared.
  $('#mTitleRow').hidden = !(m.title || []).length;
  $('#mAtcRow').hidden = !(m.atcModel || []).length;
}

function bindSettings() {
  const lines = v => v.split('\n').map(s => s.trim()).filter(Boolean);
  const upd = () => {
    const p = S.profile;
    p.id = $('#pId').value.trim();
    p.name = $('#pName').value;
    const banner = [$('#pBanner1').value.trim(), $('#pBanner2').value.trim()].filter(Boolean);
    if (banner.length) p.banner = banner; else delete p.banner;
    if ($('#pFallback').checked) { p.fallback = true; delete p.match; } else {
      delete p.fallback;
      p.match = {};
      for (const [field, id] of [['path', '#mPath'], ['title', '#mTitle'], ['atcModel', '#mAtc']]) {
        const l = lines($(id).value);
        if (l.length) p.match[field] = l;
      }
    }
    $('#matchFields').disabled = !!p.fallback;
    setDirty(true);
  };
  for (const id of ['#pId', '#pName', '#pBanner1', '#pBanner2', '#pFallback', '#mPath', '#mTitle', '#mAtc']) {
    $(id).addEventListener('input', upd);
  }
  $('#fillMatch').addEventListener('click', () => {
    const a = S.sim.aircraft || {};
    if (!a.title) return status('No aircraft loaded in MSFS', 'bad');
    // The aircraft's folder under SimObjects\Airplanes names it best. Added to the list, which keeps
    // what is there (user, 2026-11-17: it used to replace everything).
    const m = /simobjects[\\/]+airplanes[\\/]+([^\\/]+)/i.exec(a.path || '');
    if (!m) return status('MSFS has not reported this aircraft\'s file path yet; try again in a moment', 'bad');
    const folder = m[1].toLowerCase();
    const now = lines($('#mPath').value);
    if (now.some(x => x.toLowerCase() === folder)) return status(`Already matches "${folder}"`, 'good');
    $('#mPath').value = [...now, folder].join('\n');
    upd();
    status(`Added aircraft folder "${folder}"`, 'good');
  });
  // A variant in the same folder as another (user, 2026-12-19: the Vixxen with analogue
  // instruments): matched by its title, which wins over a folder match. Written as a pattern, so
  // brackets and dots in the title are escaped.
  $('#fillTitle').addEventListener('click', () => {
    const a = S.sim.aircraft || {};
    if (!a.title) return status('No aircraft loaded in MSFS', 'bad');
    const pattern = a.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const now = lines($('#mTitle').value);
    if (now.includes(pattern)) return status(`Already matches the title "${a.title}"`, 'good');
    $('#mTitle').value = [...now, pattern].join('\n');
    $('#mTitleRow').hidden = false;
    upd();
    status(`Added the title "${a.title}": shorten it to the part all its liveries share`, 'good');
  });
  // On the dock itself, sliding as when the aircraft loads (user, 2026-11-17); the dock picture shows
  // it too.
  $('#previewAnnouncement').addEventListener('click', async () => {
    try {
      const { ms } = await api('POST', '/api/announce', S.profile);
      const { images } = await api('POST', '/api/render-announcement', S.profile);
      showImages(images);
      setTimeout(renderGrid, ms || 2500);
    } catch (e) { status(`No announcement: ${e.message}`, 'bad'); }
  });
}

// ---------- pages ----------

function renderTabs() {
  const tabs = $('#pageTabs');
  tabs.innerHTML = '';
  S.profile.pages.forEach((p, i) => {
    const onDock = S.live.profile === S.profile.id && S.live.pageIndex === i;
    tabs.append(el('div', {
      class: `tab ${i === S.page ? 'active' : ''}`,
      on: { click: () => { S.page = i; S.selected.clear(); renderAll(); previewOnDockUpdate(); } },
    }, p.name || `Page ${i + 1}`, i === 0 ? el('span', { class: 'muted' }, ' (main)') : null,
    onDock ? el('span', { class: 'ondock' }, '● on dock') : null));
  });
  // The keypad layout: not a page of this profile, one layout for every keypad (user, 2026-10-30).
  if (S.keypad) {
    tabs.append(el('div', {
      class: `tab tab-keypad ${S.page === KP ? 'active' : ''}`,
      title: 'The keypad shown by every "Open a keypad" key, in every profile',
      on: { click: () => { S.page = KP; S.selected.clear(); renderAll(); } },
    }, 'Keypad', el('span', { class: 'muted' }, ' (all keypads)')));
  }
  const note = $('#keypadNote');
  note.hidden = S.page !== KP;
  if (S.page === KP) {
    note.innerHTML = '';
    const lockBtn = el('button', { title: S.keypad.locked ? 'Allow changes to the layout' : 'Put layout editing away again', on: { click: async () => {
      if (!S.keypad.locked && S.kpDirty) return status('Save or undo the keypad changes first', 'bad');
      try {
        await api('PUT', '/api/keypad', { locked: !S.keypad.locked });
        S.keypad.locked = !S.keypad.locked;
        S.selected.clear();
        renderAll();
        status(S.keypad.locked ? 'Keypad layout locked' : 'Keypad layout unlocked', 'good');
      } catch (e) { status(e.message, 'bad'); }
    } } }, S.keypad.locked ? 'Unlock' : 'Lock');
    if (S.keypad.locked) {
      note.append(el('span', {}, `The keypad layout used by every keypad${S.keypad.builtIn ? ' (the built-in one)' : ''}: locked. `), lockBtn);
    } else note.append(el('span', {}, `The keypad layout used by every keypad${S.keypad.builtIn ? ' (the built-in one)' : ''}. Give each key a role in the inspector; style it like any key. Save stores it for all profiles. `),
      lockBtn,
      el('button', { on: { click: async () => {
        if (!confirm('Go back to the built-in keypad layout?')) return;
        await api('PUT', '/api/keypad', { reset: true });
        await loadKeypad();
        S.kpDirty = false; setDirty(S.dirty);
        checkpoint(); // the reset itself is saved already: not an undo step
        renderAll();
        status('Keypad back to the built-in layout', 'good');
      } } }, 'Reset to built-in'),
      ...(S.keypad.problems || []).map(p => el('div', { class: 'warn' }, `⚠ ${p}`)));
  }
}

async function loadKeypad() {
  const r = await api('GET', '/api/keypad');
  S.keypad = { name: 'Keypad', keys: clone(r.keys), builtIn: r.builtIn, locked: r.locked, problems: r.problems, presets: r.presets };
  S.savedKeypad = clone(r.keys);
}

function bindPages() {
  $('#addPage').addEventListener('click', () => {
    const name = prompt('Page name', `Page ${S.profile.pages.length + 1}`);
    if (!name) return;
    S.profile.pages.push({ name, keys: {} });
    S.page = S.profile.pages.length - 1;
    S.selected.clear();
    setDirty(); renderAll();
  });
  const notKeypad = () => { if (S.page === KP) { status('The keypad is not a page of this profile', 'bad'); return false; } return true; };
  $('#renamePage').addEventListener('click', () => {
    if (!notKeypad()) return;
    const name = prompt('Page name', page().name);
    if (!name) return;
    page().name = name;
    setDirty(); renderTabs();
  });
  $('#delPage').addEventListener('click', () => {
    if (!notKeypad()) return;
    if (S.profile.pages.length === 1) return status('A profile needs at least one page', 'bad');
    if (!confirm(`Delete page "${page().name}"?`)) return;
    S.profile.pages.splice(S.page, 1);
    S.page = Math.max(0, S.page - 1);
    setDirty(); renderAll();
  });
  const move = d => {
    if (!notKeypad()) return;
    const to = S.page + d;
    if (to < 0 || to >= S.profile.pages.length) return;
    const ps = S.profile.pages;
    [ps[S.page], ps[to]] = [ps[to], ps[S.page]];
    S.page = to;
    setDirty(); renderAll();
  };
  $('#movePageLeft').addEventListener('click', () => move(-1));
  $('#movePageRight').addEventListener('click', () => move(1));
  $('#previewOnDock').addEventListener('click', () => (S.previewing ? stopPreviewOnDock() : startPreviewOnDock()));
  $('#showOnDock').addEventListener('click', async () => {
    if (!notKeypad()) return;
    if (S.dirty) return status('Save first, then show it on the dock', 'bad');
    try { await api('POST', '/api/show', { id: S.profile.id, page: S.page }); status('Showing on the dock', 'good'); } catch (e) { status(e.message, 'bad'); }
  });
}

// ---------- grid ----------

let renderSeq = 0;
async function renderGrid() {
  if (!S.profile) return;
  const seq = ++renderSeq;
  const k = keys();
  const live = isLivePage();
  const values = {};
  for (const slot of Object.keys(k)) values[slot] = previewValueFor(k[slot], slot);
  $('#liveNote').textContent = live ? 'Live from the sim' : '';
  const { images } = await api('POST', '/api/render', { keys: k, values, sources: previewSources() });
  if (seq !== renderSeq) return;
  showImages(images);
}

// A value that shows the key in its "on" look when nothing else is known.
function defaultPreview(key) {
  if (!key) return undefined;
  if (key.logic) return 'step 1';
  const on = Object.entries(key.states || {}).find(([, s]) => s === 'on');
  if (on) return on[0];
  const firstText = Object.keys(key.text || key.valueIcons || {})[0];
  return firstText;
}

function showImages(images) {
  const grid = $('#grid');
  grid.innerHTML = '';
  for (let slot = 0; slot < SLOTS; slot++) {
    const has = !!keys()[slot];
    const cell = el('div', {
      class: `slot ${has ? '' : 'empty'} ${S.selected.has(slot) ? 'selected' : ''}`,
      draggable: has ? 'true' : null,
      'data-slot': slot,
      on: {
        click: e => select(slot, e.ctrlKey || e.metaKey || e.shiftKey),
        dragstart: e => { e.dataTransfer.setData('text/plain', String(slot)); },
        dragover: e => {
          e.preventDefault();
          if (S.draggingItem) markDrop(S.draggingItem, slot);
          else cell.classList.add('drop');
        },
        dragleave: () => { if (!S.draggingItem) cell.classList.remove('drop'); },
        drop: e => {
          e.preventDefault();
          clearDropMarks();
          S.draggingItem = null;
          const libId = e.dataTransfer.getData('application/x-library');
          if (layoutLocked()) return;
          if (libId) { const item = S.library.find(i => i.id === libId); if (item) insertItem(item, slot); return; }
          moveKey(Number(e.dataTransfer.getData('text/plain')), slot);
        },
      },
    }, el('span', { class: 'num' }, String(slot)));
    if (images[slot]) cell.prepend(el('img', { src: images[slot], alt: '' }));
    grid.append(cell);
  }
}

function select(slot, add) {
  if (add) { if (S.selected.has(slot)) S.selected.delete(slot); else S.selected.add(slot); } else { S.selected.clear(); S.selected.add(slot); }
  renderGrid();
  renderInspector();
}

function moveKey(from, to) {
  if (from === to || Number.isNaN(from)) return;
  const k = keys();
  const a = k[from];
  const b = k[to];
  if (a) k[to] = a; else delete k[to];
  if (b) k[from] = b; else delete k[from];
  const pv = S.previewValues;
  [pv[`${S.page}:${from}`], pv[`${S.page}:${to}`]] = [pv[`${S.page}:${to}`], pv[`${S.page}:${from}`]];
  S.selected = new Set([to]);
  changed();
  renderInspector();
}

// ---------- preview mode ----------
// The profile being edited, on the dock without the sim (user, 2026-11-01): siloed even when the
// matching aircraft is loaded. Keys show the preview values; edits follow; nothing is sent.

function previewPayload() {
  const values = {};
  S.profile.pages.forEach((pg, i) => {
    values[i] = {};
    for (const [slot, key] of Object.entries(pg.keys || {})) {
      const typed = S.previewValues[`${i}:${slot}`];
      const v = typed !== undefined && typed !== '' ? typed : defaultPreview(key);
      if (v !== undefined) values[i][slot] = isNaN(Number(v)) ? v : Number(v);
    }
  });
  return { profile: S.profile, pageIndex: S.page === KP ? 0 : S.page, values, sources: previewSources() };
}

async function startPreviewOnDock() {
  try {
    const r = await api('POST', '/api/preview', previewPayload());
    S.previewing = true;
    status(r.skipped.length ? `Preview on the dock, without unfinished keys: ${r.skipped.join('; ')}`
      : 'Preview on the dock: nothing you press there reaches the sim. Stop preview to go back.', r.skipped.length ? 'bad' : 'good');
  } catch (e) { status(`No preview: ${e.message}`, 'bad'); }
  renderPreviewButton();
}

async function stopPreviewOnDock() {
  try { await api('DELETE', '/api/preview'); } catch (e) { /* the plugin restarted */ }
  S.previewing = false;
  status('Preview stopped: the dock shows the sim again', 'good');
  renderPreviewButton();
}

let previewTimer = null;
function previewOnDockUpdate() {
  if (!S.previewing) return;
  clearTimeout(previewTimer);
  previewTimer = setTimeout(async () => {
    try {
      const r = await api('PUT', '/api/preview', previewPayload());
      const sig = r.skipped.join('; ');
      if (sig && sig !== S.previewSkipped) status(`Not on the dock until finished: ${sig}`, 'bad');
      S.previewSkipped = sig;
    } catch (e) { status(`Preview: ${e.message}`, 'bad'); }
  }, 250);
}

function renderPreviewButton() {
  const b = $('#previewOnDock');
  b.textContent = S.previewing ? 'Stop preview' : 'Preview on dock';
  b.classList.toggle('primary', !!S.previewing);
}
