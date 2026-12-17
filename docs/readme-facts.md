# README: structure and fact sheet

Raw material for the README rewrite. Notes only. Checked against the code on 2026-12-08.

---

## Part 1: structure (shorthand)

1. Title + one-liner
2. What it does
   - dock side
   - editor side
3. Install
4. Where things are kept
5. Adding an aircraft  ← new, the main section
   - default aircraft
   - third-party aircraft
   - patterns found so far
6. Limits  ← new
7. Troubleshooting  ← new
8. Documentation (pointers to docs/)
9. Development

---

## Part 2: facts per section

### 1. Title + one-liner

- name: M18 MSFS Switchboard
- MSFS 2024 + VSDinside Stream Dock M18 + VSD Craft (VSDinside's Stream Dock)
- 15 display keys + 3 round buttons
- keys show real cockpit state, presses work real controls
- profile chosen automatically per loaded aircraft
- personal project, Windows only

### 2. What it does

Dock:
- profile picked on aircraft load; aircraft name announced across the keys (2.5 s)
- round buttons: ◀ page / main page / page ▶; page name announced (0.8 s)
- hold middle round button 1.5 s: opens the editor in the browser
- key types: Switch, Button, Rotary, Readout, Decorative
- status screens: MSFS not connected / loading
- keypads for XPDR, COM, NAV standby (+ custom); VFR key on XPDR
- stopwatches counting sim time (stop when paused, survive restarts)
- keyboard shortcuts sent to MSFS (for bindings with no event)
- "Sim paused" as a source

Presses:
- tap / hold (default 400 ms), hold can repeat
- several actions per press ("+ then")
- toggle / cycle, step (min, max, wrap; held step ramps), set, spring-loaded hold with release
- sim (K:) events: 1 value or up to 5, On release
- input events (B:), simvars, L: vars written directly
- Press by state: different press per sim state
- conditions: "+ or", "+ and"

Looks:
- your PNG icon library (on / off / clear versions), or drawn keys matched to it
- bars: green / red / white (armed) / outline / none
- state logic (steps checked in order) for annunciators
- level bars: fill or position line; Empty at / Full at
- colour bands (level bars, live values)
- fonts: 7 condensed + 7-Segment / 14-Segment (with unlit segments); per key, per value
- Convert (°F / °C, inHg / hPa, lb / kg, US gal / litres) + Offset
- face designer: layers (icon, text, live value, sublabel, state bar, level bar, separator, box, border), each value / state bar / level bar can read its own source

Editor (http://localhost:8765):
- dock picture drawn by the plugin's own renderer (same as the dock)
- key editor: Source / Appearance / Function / Preview
- Browse: every simvar and key event in the MSFS 2024 SDK, plus the loaded aircraft's input events
- Learn: move a control in the cockpit → input event or K event (with values) picked up
- Send now / Set / Test buttons
- Preview on dock (cut off from the sim)
- library: shipped keys + yours, groups, Update the original
- Undo / Redo (Ctrl+Z / Ctrl+Y), History (last 20 saves per profile)
- keypad layout tab (locked; Unlock to edit)
- ⓘ help on most settings

### 3. Install

- needs: Windows, VSD Craft, Node.js (any recent; the plugin itself runs on VSD Craft's bundled Node 20.8.1)
- `npm run setup` (once, and after each download)
- quit VSD Craft → `npm run deploy` → start VSD Craft
- VSD Craft: action "Switchboard Slot" on all 15 keys + 3 round buttons of one page
- connects to MSFS by itself; reconnects every 5 s
- `config.json` (plugin folder): `iconDir`, `theme` (RGB / B_C18), `announcePages`, `announceMs` (800),
  `announceAircraftMs` (2500), `editorPort` (8765), `reconnectSeconds` (5)

### 4. Where things are kept

`Documents\MSFS Switchboard\`:
- `profiles\*.json`: one per aircraft
- `history\<profile name>\`: last 20 saved versions per profile (History button)
- `library.json`: key library
- `settings.json`: Key Appearance Defaults (font, colours)
- `keypad.json`: keypad layout + lock state (absent = built-in layout = yours since 2026-12-05)
- `dock-state.json`: stopwatches

Plugin folder: `%APPDATA%\HotSpot\StreamDock\plugins\com.m18switchboard.msfs.sdPlugin`
- `logs\YYYY-MM-DD.log`
- `config.json`

Never overwritten by a deploy: everything in Documents.
Deleted profile → `.bak` copy in the profiles folder.

Repo: `my-profiles/` = backups of finished profiles (Caravan, Comanche), not loaded.

### 5. Adding an aircraft

Order of attack:
1. New profile (or Duplicate a similar one); Aircraft Profile → Add loaded aircraft (matches by folder / title / ATC model)
2. inventory the cockpit; 15 keys per page; non-critical stuff on its own page
3. per control, try in this order:
   - input event: Learn, or Browse (this aircraft)
   - standard simvar / K event: Browse (SDK catalog), Send now to test
   - L: var: VarDetect
4. readouts: simvars first (A:), L: vars for third-party state

Tools:
- Learn (editor): input events; K events with their values (listens 1 s first, then click within 30 s)
- VarDetect (yours): L: vars, click captures with markers, Activity export (JSON)
- `npm run sim:explore` (terminal, MSFS running):
  - `list [text]`, `d` (what changed), `get`, `set <input> <value>`
  - `watch <SIMVAR> [unit]`
  - `event <EVENT> [values]` (up to 5)
  - `events` (print K events as they fire)
- method that worked every time: capture a mouse click, capture the dock press, compare

Patterns found:
- **Black Square (Caravan)**
  - switch = its L: var (e.g. `L:var_CabinLights`); catch-up code reverts anything that disagrees with it
  - sometimes the aircraft sends the K event itself after the L: var changes (generator); sometimes the dock must send both (cabin lights: L: var + `ELECTRICAL_BUS_TO_BATTERY_CONNECTION_TOGGLE 16, 2`)
  - how to tell: in a click capture, a K event appearing after the L: var change, unsent by you = the aircraft sends it
  - spring-loaded switches: 0 = centre, 1 / 2 = the positions, even where the manual lists only 1 and 2 (`L:var_GeneratorSwitch`: 1 RESET, 2 TRIP)
  - deice manual mode: override L: vars since the update (`L:var_WindshieldDeiceSwitchOverride` etc.)
  - KAP140: A: autopilot simvars + indicator L: vars match the display; `L:PMS50_*` don't
  - KAP140 buttons: K events (`AP_MASTER`, `AP_NAV1_HOLD`, …); H: events not reachable
  - heading bug: `HEADING_BUG_INC` / `DEC`; input event `INSTRUMENT_HEADING_BUG` = % of a turn (× 3.6 = degrees), writes land on another scale
  - cabin temperature knob: 0-50 = 50-100 °F → Offset 50, Convert °F → °C
- **A2A (Comanche)**
  - many controls are standard input events (`SWITCH_*_2STATES`)
  - magnetos: `MAGNETO1_INCR` / `DECR` (the click sends `MAGNETO1_SET` with the next value)
  - L: vars for the rest (`L:FSelComancheLeftState`, `L:PrimerState`, cabin lights, lamp)
  - starter button pops out by itself on engine start
- **GotFriends (Vixxen)**
  - fuel pumps: `FUELSYSTEM_PUMP_TOGGLE` with the pump number (Learn found it)
  - START POWER: L: var, self-resets after 2.8 s (hold it while pressing START)
- **default aircraft**
  - input events cover most; check value scales (DA62 panel light: reads 0-100, set 0-1 → Sends × 0.01)

### 6. Limits

- H: events and B: actions: only through the "Run code" action, which needs MobiFlight's free WASM module (2026-12-17); everything else is plain SimConnect
- B: (input events): values yes (read, watch, write: toggle / cycle / step / set); their named
  actions (`B:..._Inc`, `_Dec`, `_Toggle`, `_Push`) no: those need calculator code (WASM), like H:
  events. When writing the value misbehaves (Caravan heading bug), use a standard K event or the
  aircraft's L: var
- M18 reports one key at a time: no two-key combinations
- dead ends: XCub VS selector wheel; Black Square heading bug input event
- writing a simvar only sticks where the sim allows it ([settable] in Browse)
- Windows only (keyboard shortcuts via PowerShell)

### 7. Troubleshooting

- dock shows "MSFS NOT CONNECTED": sim not running yet; reconnects every 5 s
- key shows ⚠ / no change: check the log (`logs\YYYY-MM-DD.log`, "press failed")
- editor labels "and" / "In": browser translation; page now marked not-to-translate
- after a deploy: restart VSD Craft
- broken profile save: History → Open an earlier version
- unreadable JSON file: moved aside as `*.unreadable`, not lost

### 8. Documentation

- `docs/editor.md`: the editor, screen by screen
- `docs/profiles.md`: profile format
- `docs/verified.md`: what's tested where, dated
- `docs/design-notes.md`: ideas, backlog, pinned items
- `DESIGN_BRIEF.md`: original goals + phase plan
- `docs/aircraft/`: inventories, input event lists
- `docs/hardware.md`: M18 layout, slot numbers
- `docs/icons.md`, `docs/icon-index.md`: icon library
- `docs/editor-test.md`: dock checks, up to 2026-11-25 only
- `my-profiles/`: profile backups

### 9. Development

- plugin code: Node 20.8.1 limits (VSD Craft's bundled Node)
- `npm test`: unit tests; `npm run test:editor`: editor in Chromium (Playwright)
- `node test/editor-harness.js [iconDir]`: editor on a fake sim
- `npm run sim:explore`, `npm run sim:spike`: need MSFS
- `npm run icons:index`: rebuild `docs/icon-index.md`
- `scripts/build-library.js`: after changing a shipped profile
