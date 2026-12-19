// Aircraft profiles: one JSON file per aircraft in ../profiles. See docs/profiles.md for the format.
const fs = require('fs');
const path = require('path');
const { parseShortcut } = require('./keys');
const { keypadSpec } = require('./keypad');
const { TIMER_ACTIONS } = require('./dockvars');

const { migrateProfile } = require('./migrate');

// Key types (key editor redesign, user 2026-11-01): named after the control they stand for. The
// type sets the editor's flow; the engine draws and acts from the key's fields.
const KEY_TYPES = ['switch', 'button', 'rotary', 'readout', 'decor'];
const LOOKS = ['on', 'armed', 'off', 'clear', 'none']; // none: no status bar (user, 2026-11-15)

// Sim states the plugin keeps itself: paused (1 in any pause: menu, pause, active pause).
const SIM_STATES = ['paused'];
function sourceProblems(src) {
  if (!src || typeof src !== 'object') return ['is missing'];
  if (src.timer !== undefined) return src.timer ? [] : ['needs the stopwatch\'s name'];
  if (src.sim !== undefined) return SIM_STATES.includes(src.sim) ? [] : [`sim state must be one of ${SIM_STATES.join(', ')}`];
  if (src.input || src.var) return [];
  return ['needs an input event, simvar or stopwatch'];
}

// A condition: { read, is, and: [{ read, is }] } (and: all must hold too, user 2026-12-05).
function conditionProblems(c) {
  const out = sourceProblems(c && c.read);
  if (c && c.and !== undefined) {
    if (!Array.isArray(c.and)) out.push('"and" must be a list');
    else c.and.forEach((a, j) => out.push(...sourceProblems(a && a.read).map(m => `and ${j + 1} ${m}`)));
  }
  return out;
}

// Readout state logic: { steps: [{ when: [{ read, is }], look, sublabel }], otherwise: { look, sublabel } }.
function logicProblems(logic) {
  const out = [];
  if (!Array.isArray(logic.steps)) return ['needs a list of steps'];
  logic.steps.forEach((s, i) => {
    if (!Array.isArray(s.when) || !s.when.length) out.push(`step ${i + 1} needs at least one condition`);
    for (const c of s.when || []) out.push(...conditionProblems(c).map(m => `step ${i + 1}: condition ${m}`));
    if (s.look !== undefined && !LOOKS.includes(s.look)) out.push(`step ${i + 1}: look must be on, armed, off, clear or none`);
  });
  if (logic.otherwise && logic.otherwise.look !== undefined && !LOOKS.includes(logic.otherwise.look)) out.push('otherwise: look must be on, armed, off, clear or none');
  return out;
}

// A press: one action, a list of actions done in order, or { tap, hold, holdMs } with each of
// those an action or a list. Spring-loaded keys keep a number in hold ({ hold: 4, release: 3 }).
function isTapHold(p) {
  return !!p && !Array.isArray(p) && (p.tap !== undefined || (p.hold !== undefined && typeof p.hold === 'object'));
}

function pressProblems(press, key) {
  if (isTapHold(press)) {
    const out = [];
    if (press.tap === undefined && press.hold === undefined) out.push('a tap / hold press needs a tap or a hold action');
    if (press.holdMs !== undefined && !(press.holdMs >= 20)) out.push('hold time must be at least 20 ms');
    if (press.tap !== undefined) out.push(...actionProblems(press.tap, key).map(m => `tap: ${m}`));
    if (press.hold !== undefined) out.push(...actionProblems(press.hold, key).map(m => `hold: ${m}`));
    return out;
  }
  return actionProblems(press, key);
}

function actionProblems(action, key) {
  if (Array.isArray(action)) return action.flatMap((a, i) => actionProblems(a, key).map(m => `action ${i + 1}: ${m}`));
  const a = action || {};
  const out = [];
  if (a.keypad !== undefined) { try { keypadSpec(a.keypad); } catch (e) { out.push(`keypad: ${e.message}`); } }
  if (a.timer !== undefined) {
    if (!a.timer) out.push('stopwatch press needs the stopwatch\'s name');
    if (a.action !== undefined && !TIMER_ACTIONS.includes(a.action)) out.push(`stopwatch action must be one of ${TIMER_ACTIONS.join(', ')}`);
  }
  if (a.keys !== undefined) { try { parseShortcut(a.keys); } catch (e) { out.push(`keyboard shortcut "${a.keys}": ${e.message}`); } }
  if (a.event !== undefined && !a.event) out.push('"Send a sim event" needs the event\'s name');
  // A sim event's value: a number, or up to five (user, 2026-12-01).
  for (const k of ['value', 'release']) {
    const v = a.event !== undefined ? a[k] : undefined;
    if (v === undefined || typeof v === 'number') continue;
    if (!Array.isArray(v) || !v.length || v.length > 5 || !v.every(n => typeof n === 'number')) out.push(`sim event ${k === 'value' ? 'value' : 'On release'} must be a number or a list of up to five numbers`);
  }
  if ((a.cycle || a.step !== undefined || typeof a.hold === 'number' || a.set !== undefined)
    && !(a.input || key.read?.input || a.var?.var)) {
    out.push('cycle/step/hold/set need something to act on: an input event (read.input or press.input) or a simvar (press.var)');
  }
  if (a.repeatMs !== undefined && !(a.repeatMs >= 20)) out.push('repeat must be at least every 20 ms');
  if (a.code !== undefined && !String(a.code).trim()) out.push('"Run code" needs the code (e.g. H:kas297b_VsButton)');
  // Wait (user, 2026-12-15): between actions of a list, up to a minute.
  if (a.wait !== undefined && !(typeof a.wait === 'number' && a.wait >= 0 && a.wait <= 60000)) out.push('wait must be 0 to 60000 ms');
  if (a.scale !== undefined && !(typeof a.scale === 'number' && a.scale > 0)) out.push('"sends ×" must be a number above 0');
  return out;
}
const LCD_SLOTS = 15;

// Unit conversions for the number shown (user, 2026-12-04: a cabin temperature knob read in °F,
// shown in °C). Only the shown number changes: per-value tables, state logic, level bars and
// presses keep the sim's own value.
const CONVERSIONS = {
  'f-c': v => (v - 32) * 5 / 9,
  'c-f': v => v * 9 / 5 + 32,
  'inhg-hpa': v => v * 33.8639,
  'hpa-inhg': v => v / 33.8639,
  'lb-kg': v => v * 0.45359237,
  'kg-lb': v => v / 0.45359237,
  'gal-l': v => v * 3.785411784,
  'l-gal': v => v / 3.785411784,
  // A Black Square pressurization goal is kept in metres (-304.8 to 4572 = -1000 to 15000 ft;
  // user, 2026-12-17).
  'm-ft': v => v / 0.3048,
  'ft-m': v => v * 0.3048,
};

// Calculator code for a "Run code" action (user, 2026-12-17): a bare H: event or B: action name,
// as manuals list them ("H:kas297b_VsButton"), is wrapped as "(>H:kas297b_VsButton)".
function codeOf(c) {
  const s = String(c || '').trim();
  return /^[HB]:[A-Za-z0-9_.:-]+$/.test(s) ? `(>${s})` : s;
}

function levelProblems(L) {
  const out = [];
  if (L.dir !== undefined && !['right', 'left', 'up', 'down'].includes(L.dir)) out.push('direction must be right, left, up or down');
  if (L.show !== undefined && !['fill', 'position'].includes(L.show)) out.push('show must be fill or position');
  for (const k of ['min', 'max']) if (L[k] !== undefined && typeof L[k] !== 'number') out.push(`${k} must be a number`);
  if (typeof L.min === 'number' && typeof L.max === 'number' && L.min === L.max) out.push('needs min and max to differ');
  if (L.bands !== undefined) out.push(...bandProblems(L.bands));
  return out;
}
function bandProblems(bands) {
  if (!Array.isArray(bands)) return ['bands must be a list'];
  const out = [];
  for (const [i, b] of bands.entries()) {
    if ((typeof b.below === 'number') === (typeof b.above === 'number')) out.push(`band ${i + 1} needs either "below" or "above" a number`);
    if (!b.color) out.push(`band ${i + 1} needs a colour`);
  }
  return out;
}

// Checks a profile and returns it in the current model (old forms migrated, migrate.js).
function validate(profile, file) {
  const p = migrateProfile(profile);
  const errors = [];
  if (!p.id) errors.push('missing id');
  if (!p.fallback && !p.match) errors.push('missing match');
  if (!Array.isArray(p.pages) || !p.pages.length) errors.push('missing pages');
  // Match patterns are regular expressions: one that does not compile would stop aircraft
  // matching for every profile (review 2026-10-30).
  for (const [field, patterns] of Object.entries(p.match || {})) {
    if (!Array.isArray(patterns)) { errors.push(`match.${field} must be a list`); continue; }
    for (const re of patterns) {
      try { new RegExp(re, 'i'); } catch (e) { errors.push(`match.${field}: "${re}" is not a valid pattern (${e.message})`); }
    }
  }
  for (const [i, page] of (p.pages || []).entries()) {
    for (const [slot, key] of Object.entries(page.keys || {})) {
      const where = `page ${i + 1} slot ${slot}`;
      if (!(Number(slot) >= 0 && Number(slot) < LCD_SLOTS)) errors.push(`${where}: slot must be 0-14`);
      if (!KEY_TYPES.includes(key.type)) errors.push(`${where}: type must be one of ${KEY_TYPES.join(', ')}`);
      if (key.type === 'readout' && !key.read && !key.logic) errors.push(`${where}: a readout needs a source or state logic`);
      if (key.type === 'decor' && (key.read || key.press)) errors.push(`${where}: a decorative key has no source or press action`);
      for (const k of ['levelMin', 'levelMax']) if (key[k] !== undefined && typeof key[k] !== 'number') errors.push(`${where}: ${k === 'levelMin' ? 'level bar "empty at"' : 'level bar "full at"'} must be a number`);
      if (typeof key.levelMin === 'number' && key.levelMin === key.levelMax) errors.push(`${where}: level bar "empty at" and "full at" must differ`);
      if (key.read) errors.push(...sourceProblems(key.read).map(m => `${where}: source ${m}`));
      if (key.logic) errors.push(...logicProblems(key.logic).map(m => `${where}: state logic: ${m}`));
      const faces = [['face', key.face], ...Object.entries(key.valueFaces || {}).map(([v, f]) => [`face for value ${v}`, f]),
        ...Object.entries(key.logicFaces || {}).map(([s, f]) => [`face for state ${s}`, f])];
      for (const [name, face] of faces) {
        if (!face) continue;
        if (!Array.isArray(face.layers)) { errors.push(`${where}: ${name} needs a layers list`); continue; }
        for (const L of face.layers) {
          if (!['icon', 'text', 'value', 'sublabel', 'separator', 'bar', 'rect', 'level', 'border'].includes(L.kind)) errors.push(`${where}: ${name}: unknown layer ${L.kind}`);
          if (L.kind === 'bar' && L.look !== undefined && !LOOKS.includes(L.look)) errors.push(`${where}: ${name}: bar look must be on, armed, off, clear or none`);
          if (L.kind === 'bar' && L.read !== undefined) {
            errors.push(...sourceProblems(L.read).map(m => `${where}: ${name}: state bar source ${m}`));
            for (const [v, look] of Object.entries(L.states || {})) if (!LOOKS.includes(look)) errors.push(`${where}: ${name}: state bar look for ${v} must be on, armed, off, clear or none`);
            if (L.otherwise !== undefined && !LOOKS.includes(L.otherwise)) errors.push(`${where}: ${name}: state bar Other values must be on, armed, off, clear or none`);
          }
          if (L.kind === 'level') errors.push(...levelProblems(L).map(m => `${where}: ${name}: level bar ${m}`));
          if (L.kind === 'value' && L.bands !== undefined) errors.push(...bandProblems(L.bands).map(m => `${where}: ${name}: live value ${m}`));
          if ((L.kind === 'value' || L.kind === 'sublabel' || L.kind === 'level') && L.read) errors.push(...sourceProblems(L.read).map(m => `${where}: ${name}: ${L.kind} layer source ${m}`));
        }
      }
      if (key.press) errors.push(...pressProblems(key.press, key).map(m => `${where}: ${m}`));
      for (const L of [key, ...[key.face, ...Object.values(key.valueFaces || {}), ...Object.values(key.logicFaces || {})].filter(Boolean).flatMap(f => f.layers || [])]) {
        if (L === key && key.levelShow !== undefined && !['fill', 'position'].includes(key.levelShow)) errors.push(`${where}: level bar show must be fill or position`);
        if (L.offset !== undefined && typeof L.offset !== 'number') errors.push(`${where}: offset must be a number`);
        if (L.convert !== undefined && !CONVERSIONS[L.convert]) errors.push(`${where}: unknown conversion "${L.convert}" (one of ${Object.keys(CONVERSIONS).join(', ')})`);
      }
      // Press by state (user, 2026-12-01): cases { when: [{ read, is }], press }, else key.press.
      if (key.pressWhen !== undefined) {
        if (!Array.isArray(key.pressWhen)) errors.push(`${where}: press by state must be a list of cases`);
        else key.pressWhen.forEach((c, i) => {
          const at = `${where}: press by state, case ${i + 1}`;
          if (!c || !Array.isArray(c.when) || !c.when.length) errors.push(`${at} needs at least one condition`);
          for (const w of (c && c.when) || []) errors.push(...conditionProblems(w).map(m => `${at}: condition ${m}`));
          // No press: nothing happens in that state.
          if (c && c.press !== undefined && c.press !== null) errors.push(...pressProblems(c.press, key).map(m => `${at}: ${m}`));
        });
      }
    }
  }
  if (errors.length) throw new Error(`${file}: ${errors.join('; ')}`);
  return p;
}

// Returns { profiles, errors }. Profiles keep file order (alphabetical); fallbacks go last.
function loadProfiles(dir) {
  const profiles = [];
  const errors = [];
  for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
    try {
      profiles.push(validate(JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')), file));
    } catch (e) {
      errors.push(e.message);
    }
  }
  profiles.sort((a, b) => Number(!!a.fallback) - Number(!!b.fallback));
  return { profiles, errors };
}

// match: { path: [...], title: [...], atcModel: [...] }, each a list of case-insensitive regexes.
// Any hit on any field selects the profile. The first profile that matches wins.
// The most specific match wins (user, 2026-12-19: two Vixxen variants in one folder, the
// analogue one with another autopilot): a title match beats an ATC model match, which beats a
// folder (path) match; equal matches go by file order. The fallback profile only when nothing
// matches.
const MATCH_RANK = { title: 3, atcModel: 2, path: 1 };
function matchProfile(profiles, aircraft) {
  let best = null, bestRank = 0, fallback = null;
  for (const p of profiles) {
    if (p.fallback) { fallback = fallback || p; continue; }
    for (const [field, patterns] of Object.entries(p.match || {})) {
      const value = aircraft[field];
      const rank = MATCH_RANK[field] || 1;
      if (rank > bestRank && value && (patterns || []).some(re => new RegExp(re, 'i').test(value))) { best = p; bestRank = rank; }
    }
  }
  return best || fallback;
}

module.exports = { CONVERSIONS, codeOf, loadProfiles, matchProfile, validate, isTapHold, KEY_TYPES, LOOKS };
