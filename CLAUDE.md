# M18 MSFS Switchboard

The design brief is `DESIGN_BRIEF.md`; read it first. It is the source of truth for goals,
architecture (single Node process; dock / sim / profile layers) and the phase plan.

## Current state

Phases 0, 1 and 2 done and tested by the user (2026-10-28). The editor (approved by the user,
2026-10-28, despite the brief listing a settings GUI as out of scope) is built: `docs/editor.md`.
Profiles now live in the user's Documents folder. The editor has a key library (every shipped
key and group, plus anything the user saves) and an optional face designer per key (user asks,
2026-10-28). Round 3 (2026-10-28): text as font outlines (fixes dock/preview mismatch), look
measured from icons + Look panel, faces per value, value layers with their own source, Browse
dialogs (input events with values, simvar/event catalogs with Test/Send), Learn with candidates,
save-in-place bug fix. Round 4 (2026-10-28): fixed bars and Barlow default, sliding splash,
library categories (dropdown, automatic Groups, duplicate fix), group drop outlines, Sublabel on all
keys, insert asks only about missing input events. 2026-10-29: status screens sway, COM receive
and autopilot simvars in the catalog, Switch (armable) key type, ⓘ help (texts in `HELP`, `editor/public/inspector.js`; more in
the polish pass, `docs/design-notes.md`). 2026-10-30: simvar writes, units, separator, step wrap and
ramp, decorative keys, keyboard shortcuts (all tested by the user in flight), then dock variables:
sim-time stopwatches kept across restarts, and keypads (XPDR / COM / NAV standby presets, custom),
with one editable keypad layout (`keypad.json`, editor "Keypad" tab) and an editable send pathway
per keypad key.
2026-10-30: the user confirmed a fully working C172 switchboard (their profile in Documents;
brief Phase 3 done, beyond it in features); it is now the shipped C172 profile (tests use
`test/fixtures/profiles`). Code review done 2026-10-30 (see `verified.md`); README written.
2026-11-01: **key editor redesign** to the user's schema (`docs/key-editor-schema.md`: types
Switch / Button / Rotary / Readout / Decorative, tap / hold, readout state logic, preview mode;
`plugin/migrate.js` converts old keys on read; editor in `editor/public/key-editor.js`).
2026-11-03 to 11-17: editor polish while the user built default-aircraft profiles (DA62, XCub,
Vixxen and others in their Documents folder, all working; the XCub VS selector wheel cannot be
driven, `verified.md`): level bars, borders, no-bar values, sublabel / label sizes, Key Appearance
Defaults, Aircraft Profile panel, library redesign, wording sweep. Review 2026-11-17 (`verified.md`).
All of it confirmed on the dock by the user (2026-11-25).
Third-party aircraft (from 2026-11-25): VarDetect (user's tool, reads L: vars through its own
WASM module) finds names; L: var writes and Learn for sim (K:) events (with parameters, on
separate watch connections) confirmed on the Vixxen; sim events have On release. The M18 reports
one key at a time (`docs/hardware.md`).
2026-12-01: Black Square Caravan under way: sim events with several values; Black Square switches
need their L: var written and the click's event sent in one press (`verified.md`); Press by state
(`pressWhen`, Function > By state) for keys that act differently by sim state (AP UP / DN),
confirmed in the sim; segment display fonts (7- / 14-Segment, per-key font, value font and
colour, unlit segments). 2026-12-04: save history (last 20 versions per profile, History
dialog) and Undo / Redo in the editor. The user: personal use only (no sharing plans for now);
no airliners, so no PMDG / Fenix style SDK events needed. 2026-12-05: the Caravan profile is
complete (user's Documents folder). 2026-12-07: A2A Comanche complete too: third-party aircraft
from three developers (GotFriends, Black Square, A2A) on SimConnect alone. 2026-12-17: H: events
became a functional need (a KAS 297B's VS mode): the "Run code" action sends calculator code
through MobiFlight's free WASM module, over SimConnect client data (user's choice; the only
optional add-on; everything else stays plain SimConnect).
Status 2026-12-07: all phases of `DESIGN_BRIEF.md` done; the user adds aircraft in the editor as
they fly them. Pinned, not needed so far (user, 2026-12-07): stepping a value through a sim event
(`docs/design-notes.md`). The Wait step was built 2026-12-15 (momentary switches).

## Editor wording (user, 2026-11-17)

Section titles and buttons are short and plain (e.g. "Preview Announcement", "Add loaded
aircraft", "Source / Appearance / Function"); explanations go in ⓘ help or tooltips, not in labels.

## Profile content principles (user, 2026-10-27)

- Base profiles on the controls actually in each aircraft's cockpit, not only those named in the
  brief. Inventory per aircraft (e.g. `docs/aircraft/c172-controls.md`) before writing a profile.
- Be thorough but judicious: 15 display keys. Leave out controls with no practical use in the sim
  (e.g. C172 cabin 12V power, alternate static air). **When unsure whether a control matters,
  ask the user.**
- Keep it readable and follow the real panel layout where possible.
- Non-critical controls (e.g. cockpit lighting dimmers) go on their own page.
- Multi-position switches may be simplified when space is tight (e.g. C172 standby battery as
  ARM/OFF only, TEST not modelled), noted as a known simplification.
- The user's ideas for later stages are collected in `docs/design-notes.md`; check it when
  starting a phase.

The dock software on the user's PC is **VSD Craft** (VSDinside's branding of Stream Dock); its
data folder is still `%APPDATA%\HotSpot\StreamDock`.

## Layout

- `plugin/com.m18switchboard.msfs.sdPlugin/`: the Stream Dock plugin folder as deployed.
  - `plugin/dock.js`: dock layer, the only code that speaks the Stream Dock protocol.
  - `plugin/index.js`: entry point; wires dock, sim and engine; key coordinates to slots.
  - `plugin/engine.js`: profile engine (pages, watches, presses, status screens).
  - `plugin/profiles.js`: profile loading, validation, aircraft matching. `plugin/migrate.js`:
    converts keys saved by earlier versions (armable, ramp, hold-to-reset) to the current model.
  - `plugin/render.js`: key images (library icons or generated SVG tiles).
  - `plugin/icons.js`: icon library lookup (naming scheme in `docs/icons.md`).
  - `plugin/png.js`: minimal PNG reader (finds an icon's content box for cropping).
  - `plugin/theme.js`: measures the user's icons (state bar geometry and colours, accent colour)
    so drawn keys match them.
  - `fonts/`: bundled OFL fonts; text on keys is drawn as outlines with opentype.js (VSD Craft's
    SVG renderer ignores text features browsers support). `catalog/`: every simvar and key event
    of the MSFS 2024 SDK for the editor's Browse dialogs, generated by `scripts/build-catalog.py`
    (hand-picked common ones in `catalog/common-*.json`, listed first).
  - `plugin/dockvars.js`: dock variables (stopwatches counting sim time, saved in
    `dock-state.json` next to the profiles folder). `plugin/keypad.js`: keypad presets, roles,
    built-in layout, typing, encoding (the layout lives in `keypad.json`; the engine draws it).
  - `plugin/keys.js` + `plugin/keys-helper.ps1`: keyboard shortcuts sent to the sim (SendInput
    scancodes through a PowerShell helper, Windows only).
  - `plugin/store.js`: the user's profile folder (seed, read, write, watch) and presets.
  - `plugin/editor/server.js` + `editor/public/`: the editor (local web page, port 8765, this PC
    only: changes need the `X-Switchboard` header). The page is classic scripts sharing globals,
    loaded in order by `index.html`: `core.js` (state, helpers, save), `pages.js`, `library.js`,
    `inspector.js` (inspector, `HELP` texts), `inspector-parts.js`, `key-editor.js` (the key
    editor: type, sections, state logic, tap / hold, save rules), `browse.js`, `face.js`,
    `look.js`, `main.js` (start-up).
  - `plugin/sim/simconnect.js`: sim layer, `SimBackend` implemented on node-simconnect.
  - `profiles/*.json`, `library.json`: shipped starting points (profiles copied to the user's
    folder when missing; library items merged in unless the user deleted them). `library.json` is
    generated by `scripts/build-library.js` from the shipped profiles: rerun it after changing
    one. Format in `docs/profiles.md`. `config.json`: user settings.
- `scripts/`: `make-icons.js` (placeholder PNGs), `deploy.js` (copy to `%APPDATA%`, Windows),
  `index-icons.js` (lists the user's icon library into `docs/icon-index.md`),
  `sim-spike.js` (Phase 1: standalone sim test, `npm run sim:spike`), `sim-explore.js`
  (lists an aircraft's input events and reports cockpit changes; `events` prints sim events as
  they fire; `npm run sim:explore`).
- `test/`: `fake-host.js` (stand-in Stream Dock host), `icons.test.js`, `simconnect.test.js`
  (backend against a fake SimConnect handle), `engine.test.js` (engine with the real profiles
  against a fake sim), `store.test.js` (profile folder, library merging), `catalog.test.js`, `keys.test.js`, `fake-sim.js`. Run all
  with `npm test`; they pass on Node 20.8.1 too. `fixtures/profiles/`: the profiles the engine
  and editor tests run on (not the shipped ones). `editor.e2e.js` drives the editor in
  Chromium against `editor-harness.js` (`npm run test:editor`, needs Playwright);
  `node test/editor-harness.js [iconDir]` runs the editor on a fake sim for development.
- `my-profiles/`: backup copies of the user's finished profiles (not shipped or loaded).
- `docs/aircraft/`: per-aircraft control inventories and input event lists.
- `docs/hardware.md`: M18 key layout and slot numbering. `docs/icons.md`, `docs/icon-index.md`:
  icon library.
- `docs/sdk-notes.md`: SDK summary. `docs/verified.md`: verified vs assumed, keep it updated.

## Rules

- Record findings in `docs/verified.md` with date and method; never present untested as verified.
- Dev happens in a Linux container without the device or the sim: anything needing either is
  tested by the user on Windows.
- One action ("Switchboard Slot") on every key; the plugin owns all drawing and paging.
- Stream Dock bundles Node 20.8.1: no syntax or APIs newer than that in plugin code.
