// Switchboard editor. Edits the profile JSON files in the user's profile folder through the
// plugin's local API. Previews are drawn by the plugin's own renderer, so they match the dock.
'use strict';

const $ = sel => document.querySelector(sel);
const COLS = 5;
const SLOTS = 15;

const S = {
  files: [],
  file: null,
  profile: null,
  dirty: false,
  page: 0,
  selected: new Set(),
  previewValues: {}, // `${page}:${slot}` -> value typed in the inspector
  live: { profile: null, pageIndex: null, values: {} },
  sim: {},
  icons: [],
  inputs: [],
  library: [],
  clipboard: null,
  keypad: null, // the keypad layout, edited as a page of its own: { name, keys, builtIn, problems }
  kpDirty: false,
};
const KP = 'kp'; // S.page while the keypad layout is being edited
// The keypad layout's editing is locked (user, 2026-12-05): true, with a note, while on its tab.
function layoutLocked() {
  if (S.page !== KP || !S.keypad || !S.keypad.locked) return false;
  status('The keypad layout is locked: Unlock it above the keys first', 'bad');
  return true;
}

// ---------- helpers ----------

async function api(method, url, body) {
  const res = await fetch(url, {
    // X-Switchboard: the server only takes changes carrying it (blocks other websites).
    method, headers: { 'X-Switchboard': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

let statusTimer = null;
function status(msg, kind = '') {
  const el = $('#status');
  el.textContent = msg;
  el.className = `status show ${kind}`;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => { el.className = 'status'; }, kind === 'bad' ? 8000 : 2500);
}

function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else if (k === 'class') e.className = v;
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
}

const clone = o => JSON.parse(JSON.stringify(o));
const page = () => (S.page === KP ? S.keypad : S.profile.pages[S.page]);
const keys = () => (page().keys = page().keys || {});
const rc = slot => [Math.floor(slot / COLS), slot % COLS];
const slotOf = (r, c) => (r >= 0 && r < 3 && c >= 0 && c < COLS ? r * COLS + c : null);
const parseVal = v => (v === '' || v === undefined ? undefined : isNaN(Number(v)) ? v : Number(v));

function setDirty(d = true) {
  S.dirty = d;
  $('#dirty').hidden = !(S.dirty || S.kpDirty);
  if (d) noteEdit();
}

// ---------- undo / redo ----------
// Undo (user, 2026-12-04): steps back through the edits since the profile was opened, saves
// included. Edits in quick succession (typing a label) are one step: a step ends after a pause.
// The keypad layout is part of the same history. The open profile's states are kept as JSON.
const UNDO_PAUSE = 800; // ms without an edit that ends a step
const UNDO_KEEP = 200;
const U = { undo: [], redo: [], base: null, timer: null };
const snapshot = () => JSON.stringify({ p: S.profile, k: S.keypad ? S.keypad.keys : null });

// The state as it is now is where the next edit starts from (after loading, saving or undoing).
function checkpoint() {
  clearTimeout(U.timer);
  U.timer = null;
  U.base = S.profile ? snapshot() : null;
  updateUndoButtons();
}
function resetUndo() {
  U.undo = []; U.redo = [];
  checkpoint();
}
// Called after each edit: the first edit of a step keeps the state from before it.
function noteEdit() {
  if (U.base === null) return;
  if (!U.timer) {
    if (snapshot() === U.base) return;
    U.undo.push({ state: U.base, page: S.page });
    if (U.undo.length > UNDO_KEEP) U.undo.shift();
    U.redo = [];
  }
  clearTimeout(U.timer);
  U.timer = setTimeout(() => { U.timer = null; U.base = snapshot(); }, UNDO_PAUSE);
  updateUndoButtons();
}
function undo() { stepHistory(U.undo, U.redo, 'Undone'); }
function redo() { stepHistory(U.redo, U.undo, 'Redone'); }
function stepHistory(from, to, word) {
  if (!from.length) return;
  const entry = from.pop();
  to.push({ state: snapshot(), page: entry.page });
  const { p, k } = JSON.parse(entry.state);
  S.profile = p;
  // A locked keypad layout stays as it is (review 2026-12-05: undoing into an older layout made
  // it unsaved, its save was refused, and that stopped the profile saving too).
  if (S.keypad && k && !S.keypad.locked) S.keypad.keys = k;
  S.page = entry.page === KP || entry.page < S.profile.pages.length ? entry.page : 0;
  // Unsaved when it differs from what is on disk.
  S.dirty = JSON.stringify(cleanedProfile(S.profile)) !== JSON.stringify(cleanedProfile(S.saved));
  S.kpDirty = !!(S.keypad && S.savedKeypad) && savedForm({ k: S.keypad.keys }) !== savedForm({ k: S.savedKeypad });
  $('#dirty').hidden = !(S.dirty || S.kpDirty);
  checkpoint();
  renderAll();
  previewOnDockUpdate();
  status(`${word}${S.page === KP ? ' (keypad)' : S.profile.pages[S.page] ? ` (${S.profile.pages[S.page].name || `page ${S.page + 1}`})` : ''}`, 'good');
}
function updateUndoButtons() {
  const u = $('#undo'), r = $('#redo');
  if (u) u.disabled = !U.undo.length && !U.timer;
  if (r) r.disabled = !U.redo.length;
}

// ---------- save history ----------
// The versions saved earlier (the last 20, kept by the plugin): open one in the editor, where it
// can be looked at, saved again, or left with Undo.
async function showHistory() {
  if (!S.file) return;
  let versions;
  try { ({ versions } = await api('GET', `/api/profiles/${encodeURIComponent(S.file)}/history`)); } catch (e) { return status(e.message, 'bad'); }
  const when = t => {
    const d = new Date(t);
    const day = d.toDateString() === new Date().toDateString() ? 'Today' : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
    return `${day} ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
  };
  const dlg = el('dialog', { class: 'small-dialog history-dialog' });
  const close = () => { dlg.close(); dlg.remove(); };
  dlg.append(el('h3', {}, `History: ${S.profile.name || S.profile.id}`),
    versions.length ? el('div', { class: 'history-list' }, ...versions.map((v, i) => el('div', { class: 'history-row' },
      el('span', { class: 'history-when' }, when(v.time)),
      el('span', { class: 'muted' }, `${v.pages} page${v.pages === 1 ? '' : 's'}, ${v.keys} keys${i === 0 ? ' · last saved' : ''}`),
      el('button', { on: { click: async () => {
        try {
          const p = await api('GET', `/api/profiles/${encodeURIComponent(S.file)}/history/${v.id}`);
          close();
          S.profile = p;
          S.page = Math.min(S.page === KP ? 0 : S.page, p.pages.length - 1); // same page and key, to compare
          setDirty(JSON.stringify(cleanedProfile(S.profile)) !== JSON.stringify(cleanedProfile(S.saved)));
          noteEdit();
          renderAll();
          previewOnDockUpdate();
          status(`Opened the version from ${when(v.time)}: Save to keep it, Undo to go back`, 'good');
        } catch (e) { status(e.message, 'bad'); }
      } } }, 'Open'))))
      : el('p', { class: 'muted' }, 'Nothing saved yet. Each save from now on is kept here (the last 20).'),
    el('div', { class: 'dialog-buttons' }, el('button', { on: { click: close } }, 'Close')));
  document.body.append(dlg);
  dlg.showModal();
}

// An edit: to the keypad layout while its tab is open, otherwise to the profile.
function changed() {
  if (S.page === KP) { S.kpDirty = true; setDirty(S.dirty); } else setDirty(true);
  noteEdit();
  renderGrid();
  previewOnDockUpdate(); // pages.js: a preview on the dock follows the edits
  updateRevertButton();
}

// Revert changes lights up as soon as the key differs from its saved version, and goes dim on save.
function updateRevertButton() {
  const rb = $('#revertKey');
  if (!rb || S.selected.size !== 1) return;
  const d = keyChanged([...S.selected][0]);
  rb.disabled = !d;
  rb.title = d ? 'Undo every change to this key since the last save' : 'No changes to this key since the last save';
}

// ---------- loading ----------

async function loadFiles(selectFile) {
  const { profiles, errors } = await api('GET', '/api/profiles');
  S.files = profiles;
  const sel = $('#profileSelect');
  sel.innerHTML = '';
  for (const p of profiles) {
    sel.append(el('option', { value: p.file }, p.error ? `${p.file} (unreadable)` : `${p.name || p.id} (${p.file})`));
  }
  if (errors.length) status(`Some profiles have problems: ${errors.join(' | ')}`, 'bad');
  const pick = selectFile || S.file || (profiles.find(p => p.id === S.sim.activeProfile) || profiles[0] || {}).file;
  if (pick) await openFile(pick);
}

async function openFile(file) {
  if (S.dirty && !confirm('Discard unsaved changes?')) { $('#profileSelect').value = S.file; return; }
  S.file = file;
  S.profile = await api('GET', `/api/profiles/${encodeURIComponent(file)}`);
  S.saved = clone(S.profile); // as on disk: what Revert changes goes back to
  S.page = S.sim.activeProfile === S.profile.id ? Math.min(S.sim.pageIndex || 0, S.profile.pages.length - 1) : 0;
  S.selected.clear();
  $('#profileSelect').value = file;
  setDirty(false);
  resetUndo();
  renderAll();
}

// Drops empty optional tables the inspector creates while editing. Works in place: the open
// inspector holds references into the profile, and replacing it with a copy made later edits
// go to the copy nobody saves (user report 2026-10-28: a face layer stopped taking edits).
function clean(p) {
  for (const pg of p.pages || []) {
    for (const key of Object.values(pg.keys || {})) {
      if (key.sublabel === '') delete key.sublabel;
      for (const m of ['text', 'sublabels', 'valueIcons', 'states']) {
        if (key[m]) for (const [k, v] of Object.entries(key[m])) if (v === '') delete key[m][k];
        if (key[m] && !Object.keys(key[m]).length) delete key[m];
      }
      if (key.valueFaces && !Object.keys(key.valueFaces).length) delete key.valueFaces;
      if (key.logicFaces && !Object.keys(key.logicFaces).length) delete key.logicFaces;
      for (const f of [key.face, ...Object.values(key.valueFaces || {}), ...Object.values(key.logicFaces || {})].filter(Boolean)) {
        for (const L of f.layers || []) if (L.sublabels) for (const [k, v] of Object.entries(L.sublabels)) if (v === '') delete L.sublabels[k];
      }
    }
  }
}

async function save() {
  if (S.kpDirty) {
    try {
      clean({ pages: [S.keypad] });
      const r = await api('PUT', '/api/keypad', { keys: S.keypad.keys });
      S.savedKeypad = clone(S.keypad.keys);
      S.kpDirty = false;
      checkpoint();
      updateRevertButton();
      S.keypad.builtIn = false;
      S.keypad.problems = r.problems;
      setDirty(S.dirty);
      status(r.problems.length ? `Keypad saved, but: ${r.problems.join('; ')}` : 'Keypad saved: every keypad uses it now.', r.problems.length ? 'bad' : 'good');
      renderTabs();
    } catch (e) {
      return status(`Keypad not saved: ${e.message}`, 'bad');
    }
    if (!S.dirty) return;
  }
  // Save rules per type (user schema): every key must have what its type needs.
  const problems = [];
  S.profile.pages.forEach((pg, i) => {
    for (const [slot, key] of Object.entries(pg.keys || {})) {
      const why = keyProblems(key);
      if (why) problems.push(`${pg.name || `page ${i + 1}`}, key ${slot}: ${why}`);
    }
  });
  if (problems.length) return status(`Not saved: ${problems.join('; ')}`, 'bad');
  try {
    // Settings a key's type does not use go at save (user schema), not when the type changes.
    for (const pg of S.profile.pages) for (const key of Object.values(pg.keys || {})) cleanUnused(key);
    clean(S.profile);
    await api('PUT', `/api/profiles/${encodeURIComponent(S.file)}`, S.profile);
    S.saved = clone(S.profile);
    setDirty(false);
    checkpoint();
    updateRevertButton();
    status('Saved. The dock picks it up within a second.', 'good');
    loadFilesQuiet();
  } catch (e) {
    status(`Not saved: ${e.message}`, 'bad');
  }
}

async function loadFilesQuiet() {
  const { profiles } = await api('GET', '/api/profiles');
  S.files = profiles;
}

// ---------- header / sim status ----------

async function pollState() {
  try {
    S.sim = await api('GET', '/api/state');
    // The dock may have left preview (plugin restart, another editor tab): follow it.
    if (S.previewing !== !!S.sim.preview) { S.previewing = !!S.sim.preview; renderPreviewButton(); }
    const a = S.sim.aircraft || {};
    $('#simStatus').innerHTML = '';
    $('#simStatus').append(
      S.sim.connected ? el('span', { class: 'on' }, 'MSFS connected') : el('span', {}, 'MSFS not connected'),
      a.title ? ` · ${a.title}` : '',
      S.sim.activeProfile ? ` · profile in use: ${S.sim.activeProfile}` : '',
    );
    const live = await api('GET', '/api/live');
    // Redraw only when something on screen could have changed.
    const sig = JSON.stringify([live, S.sim.activeProfile, S.sim.connected]);
    S.live = live;
    if (sig !== S.lastSig) {
      S.lastSig = sig;
      renderTabs();
      renderGrid();
    }
  } catch (e) {
    $('#simStatus').textContent = 'Plugin not reachable (is VSD Craft running?)';
  }
}

function isLivePage() {
  return S.profile && S.live.profile === S.profile.id && S.live.pageIndex === S.page && !S.dirty;
}

// ---------- revert ----------
// Revert changes (user, 2026-11-03): a key back to how it was when last saved (or loaded).

// The saved version of the key in this slot of the page being edited (undefined: none saved).
function savedKey(slot) {
  if (S.page === KP) return S.savedKeypad ? S.savedKeypad[slot] : undefined;
  if (!S.saved) return undefined;
  const now = S.profile.pages[S.page];
  // The same page in the saved copy: by position, unless pages were added or moved since.
  const pg = S.saved.pages.length === S.profile.pages.length ? S.saved.pages[S.page] : S.saved.pages.find(p => p.name === now.name);
  return pg && pg.keys ? pg.keys[slot] : undefined;
}
// Compared as they would be saved (unused settings and empty tables removed).
function savedForm(key) {
  if (!key) return '';
  const p = { pages: [{ keys: { x: clone(key) } }] };
  if (typeof cleanUnused === 'function') cleanUnused(p.pages[0].keys.x);
  clean(p);
  return JSON.stringify(p.pages[0].keys.x);
}
function keyChanged(slot) {
  return savedForm(keys()[slot]) !== savedForm(savedKey(slot));
}
function revertKey(slot) {
  const was = savedKey(slot);
  if (was) keys()[slot] = clone(was); else delete keys()[slot];
  // Nothing else changed since the save: no longer unsaved.
  const same = S.page === KP
    ? savedForm({ k: S.keypad.keys }) === savedForm({ k: S.savedKeypad })
    : JSON.stringify(cleanedProfile(S.profile)) === JSON.stringify(cleanedProfile(S.saved));
  if (S.page === KP) { S.kpDirty = !same; setDirty(S.dirty); } else setDirty(!same);
  noteEdit();
  renderGrid();
  previewOnDockUpdate();
  renderInspector();
  status(was ? `Key ${slot} is back as it was saved` : `Key ${slot} removed: it was not there when saved`, 'good');
}
function cleanedProfile(p) {
  const c = clone(p);
  for (const pg of c.pages || []) for (const k of Object.values(pg.keys || {})) if (typeof cleanUnused === 'function') cleanUnused(k);
  clean(c);
  return c;
}
