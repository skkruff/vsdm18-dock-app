# Verified vs assumed

Each entry: status, date, how. **Verified** means tested against the real thing. **From source**
means read in SDK/library code but not run on the hardware or sim. **Assumed** means neither.

## Section 7 questions

| # | Question | Status | Finding |
|---|---|---|---|
| 1 | Which keys are LCD, grid, key resolution | Verified (2026-10-27) | 15 LCD keys in 5 columns x 3 rows, row 0 at the bottom. 3 plain buttons below, reported as column 5. Images scale to the key without cropping. Native LCD resolution still unknown (not needed so far). Details and slot map in `hardware.md`. |
| 2 | SDK calls: setImage, setTitle, setState, profile/page switching | Partly verified (2026-10-27) | setImage (PNG/JPG/GIF base64, SVG), setTitle, setState documented. `switchToProfile` not documented, so the plugin redraws keys itself for pages. Key icon size per docs: 128x128. On the M18: SVG and base64 PNG setImage both display correctly. setTitle and the SVG readout also display as intended (user report). |
| 3 | Does Stream Dock load Elgato plugins | Open | Protocol is Elgato-compatible (Qt SDK even names `connectElgatoStreamDeckSocket`), which makes it likely for simple JS plugins. Not tested. Not required. |
| 4 | SimConnect library for MSFS 2024 | Verified: user's Node v24 (2026-10-27) and inside VSD Craft on Node 20.8.1 (2026-10-28) | `node-simconnect` 4.2.1 (2026-10-03): pure TypeScript over TCP, no native DLL, README lists MSFS 2024 and a `SunRise` (2024) protocol, includes input event APIs (useful for Phase 5). **Conflict:** 4.2.x declares Node >= 20.17; Stream Dock bundles 20.8.1. 4.1.0 declares Node >= 18. See open decision below. |
| 5 | C172 variables and events | Verified (2026-10-27/28) | All section 5 variables read and track cockpit changes; all events move their variable, except avionics: AVIONICS MASTER SWITCH / AVIONICS_MASTER_SET do not touch the cockpit's two bus switches. The **input events** ELECTRICAL_LINE_BUS_n_TO_AVIONICS_BUS_n do, both ways. Every C172 switch is available as an input event. Full table in `aircraft/c172-controls.md`. |
| 6 | Detecting aircraft change | Verified (2026-10-27) | See "Aircraft detection" below. |

## Aircraft detection (MSFS 2024, 2026-10-27 sim-spike run)

- Connected with protocol KittyHawk; sim reports `SunRise` 12.2 build 282174.
- TITLE is the preset name (`C172SP G1000 Passengers`); ATC MODEL is a localisation key
  (`ATCCOM.AC_MODEL C172.0.text`), so match it with a pattern like `C172`.
- The AircraftLoaded system event gives the aircraft.cfg path, which names the package
  (`asobo-aircraft-c172sp-as1000`, `bksq-aircraft-caravanpro`). The path is the only field that
  separates the Black Square Caravan from the default Caravan (both ATC MODEL C208).
- Picking an aircraft in the free flight menu already changes TITLE and ATC MODEL (the menu
  counts as a loaded aircraft), and fires AircraftLoaded. Loading into the flight fires it again
  with the same path. MSFS 2024 cannot change aircraft mid-flight.
- TITLE changed about 1 ms before ATC MODEL, and the path 2.7 s after: the backend now waits for
  them to settle (750 ms debounce) and asks for the current path on connect.
- Restart flight (Esc menu) fires AircraftLoaded with the same path and resets switch states;
  no aircraft change. The dock redraws from the value changes alone.
- Cold and dark load resets all switches to off about 25 s after the aircraft appears.

## Log

- 2026-10-25, from source: plugin registration and event names, read from the SDK templates.
- 2026-10-27, hardware: Phase 0 diagnostic on the user's M18 under VSD Craft 3.10.188.226.
  Plugin loads on the built-in Node, all 18 keys and buttons register and send presses,
  PNG test card shows all four edges and square quadrants. See `hardware.md`.
- 2026-10-27, icon library: 1,803 PNGs, all 512x512, 394 bases, all match the naming scheme
  (`icon-index.md`).
- 2026-10-27, docs: sdk.key123.vip reachable; SDK notes checked against it, corrections in `sdk-notes.md`.
- 2026-10-27, from screenshot: icon library naming `<base>[_<state>]_<theme>.png`, see `icons.md`.
- 2026-10-25, verified in fake host only: our plugin registers, maps `willAppear` coordinates to a
  slot, sends SVG and base64 PNG `setImage` messages (`npm run test:host`). Proves our side
  of the protocol, nothing about the device.

- 2026-10-27, sim: Phase 1 spike in MSFS 2024 with the C172 G1000 (log reviewed). Results in
  the table above and `aircraft/c172-controls.md`. Transponder code reads as plain decimal (1200).
- 2026-11-25, user (sim, Aeroprakt Vixxen, third-party) with VarDetect: the START POWER switch
  (flick up, drops back by itself after about 2.8 s; then START) is `L:SWITCH_STARTER_MOM`
  (0 / 1); the aircraft sends K:SET_STARTER1_HELD 0 as it drops back. Writing the L: var from the
  dock works (the engine starts with it at 1: first confirmed L: var write, via "Acts on:
  Simvar"), but does not start the aircraft's countdown: that lives in the switch's click code,
  which has no input event (`list STARTER` in sim:explore: only ELECTRICAL_STARTER_1, the START
  button). User's choice: no timed approximation from our side.
  Later the same day, from the A32 iS POH (A32-iS-129-POH, engine start steps 15-19): START POWER
  is held UP by hand while pressing START, and both are released together. The sim's 2.8 s
  self-reset stands in for the hand you cannot use with a mouse; "hold while pressed" on the L: var
  is the real procedure.
- 2026-12-19, unit + editor tests only: profile matching picks the most specific hit (title,
  then ATC model, then path; ties alphabetical), and "Add loaded variant" adds the loaded title.
  For the user's Vixxen variant with analogue instruments (same folder, another autopilot).
- 2026-12-17, user (sim + dock): "Run code" works: H: events through MobiFlight's WASM module
  (module only, no Connector running). Same day: Black Square's L:var_pressurizationGoal is in
  metres (-304.8 to 4572), the manual's -1000 to 15000 is feet: Convert gained metres / feet.
- 2026-12-17, unit + editor tests only (fake SimConnect): "Run code" action through MobiFlight's
  WASM module: client data areas MobiFlight.Command / MobiFlight.Response, 256-byte strings,
  MF.Ping / MF.Pong once per connection, MF.SimVars.Set.<code> then MF.DummyCmd. The protocol is
  taken from the module's documentation and has not met the real module yet. Explorer: `code`.
- 2026-12-17, editor tests only: rotary defaults tap 25 / hold 10 (every 100 ms); a simvar
  source flows to the key's value actions (typed, Browse or Learn), and back off when the source
  becomes an input event; actions pointed elsewhere by hand are left.
- 2026-12-15, unit + editor tests only: Wait action in action lists (the rest runs later; still
  after a page change, dropped on an aircraft change, MSFS closing or a preview).
- 2026-12-15, user report + browser check: Ctrl+C / Ctrl+V (and Ctrl+S) did nothing with Caps Lock
  on: the browser reports the letter as "C", and the shortcuts checked for "c". Letters are now
  compared in either case (Undo / Redo already were); checked in Chromium with a capital C / V.
- 2026-12-07, user (sim + dock), shown working by the finished Caravan and Comanche profiles:
  face State bar layers with their own source (Comanche GPSS key), colour bands on live values
  (Caravan cabin temperature), level bar Show position (Caravan air levers), Convert and Offset,
  segment fonts, press by state. Still only in tests: keypad lock, library update in place,
  "+ and", the 2026-12-05 review fixes, fractional steps, the editor's notranslate.
- 2026-12-07, user (sim + dock): A2A Comanche profile complete (4 pages, 51 keys) and the
  Caravan updated for Black Square's patch (deice override L: vars, starter on its L: var, heading
  bug keys). Third-party aircraft from three developers (GotFriends Vixxen, Black Square
  Caravan, A2A Comanche) work through SimConnect alone: input events, simvars and L: vars,
  K events (with several values), no H: events or WASM module. Backups in my-profiles/.
- 2026-12-07, user report: the face designer's "y" and "w" labels showed as "and" and "In": the
  browser's automatic translation. The editor page is now marked not for translation
  (translate="no", notranslate meta); not yet seen on the user's PC.
- 2026-12-07, user (sim, Caravan) with VarDetect: B:INSTRUMENT_HEADING_BUG reports the bug as a
  percentage of a turn (heading = value x 3.6; about 0.2808 per click). Writing it from the dock
  moved the bug, but to about a tenth of the value written (92.28 -> 9.3, 9.28 -> 1.0), snapped
  to the knob's steps: the aircraft takes writes on another scale. HEADING_BUG_INC / DEC work and
  stay. Plugin fixes from the same test (unit tests): steps no longer round their starting value
  to a whole number (a 0.2778 step was lost), and a step on a watched target that has not
  reported yet does nothing rather than start from the key's own value in other units.
- 2026-12-07, user (sim + dock): Offset works on the Caravan's TEMP TARGET key (Offset 50, Convert
  °F to °C); the CABIN TEMP readout is unchanged by the update. Since the update, the 3D generator
  switch also moves when the dock writes L:var_GeneratorSwitch (it did not before, 2026-12-05).
- 2026-12-07, unit + editor tests: Offset on shown values (added before Convert), for the
  Caravan's cabin temperature knob, which after an update reads 0-50 for 50-100 °F (user report).
  The user got the A2A Comanche magneto steppers working with MAGNETO1_INCR / DECR; stepping a
  value through a sim event ("Acts on: sim event") is pinned for later.
- 2026-12-05, unit + editor tests: the user's keypad layout (their keypad.json) is the built-in
  one: 1 2 3 typed ENT / 4 5 6 title CANCEL / 7 8 9 0 DEL.
- 2026-12-05, code review of everything since the 2026-11-17 review (sim layer, engine,
  renderer, validation, store, editor server and pages), with tests for each fix; all unit and
  editor tests also pass on Node 20.8.1. Fixed: (1) a negative sim event value (a learned -1, a
  VS of -500) threw "out of range" in node-simconnect, which writes event data unsigned: now sent
  as two's complement, fractions cut; (2) a page or aircraft change while a spring-loaded key was
  held dropped its release (a START or generator TRIP left held): the release is sent then;
  (3) Undo could put a locked keypad layout back to an older version, whose refused save then
  stopped the profile saving: a locked layout is left alone; (4) keys saved to the library as a
  new item still pointed at the old one (or at none): they now point at the item just saved.
  Left as is: a deleted profile's history stays, so a new profile saved under the same file name
  shows the old versions (a way to recover a deleted profile).
- 2026-12-05, editor tests only: keypad layout locked (Unlock / Lock in the Keypad tab, kept in
  keypad.json; the server refuses layout changes while locked).
- 2026-12-05, unit + editor tests only: library items updated in place (Update "‹item›" when
  saving keys inserted from it; shipped items keep the user's keys across updates). All small
  dialogs now fit their contents (they stretched to full height).
- 2026-12-05, unit + editor tests only: "+ and" conditions in state logic and press by state.
- 2026-12-05, user: save history and Undo / Redo work in the editor on their PC.
- 2026-12-05, user (sim + dock): Black Square Caravan (passenger + cargo pod) profile complete
  and working, 6 pages (Primary, Ice & Int. Lights, Radio Stack, Autopilot with KAP140 segment
  annunciators, Climate Controls, Auxiliary). Uses L: var writes, K events with two values, press
  by state, state logic, segment fonts, convert, level bar position, colour bands and state bars
  with their own source. The amphibian would need water rudder keys (not done).
- 2026-12-05, unit + editor tests only: face State bar layers with their own source (look per
  value, Other values, clear while unknown).
- 2026-12-05, user (sim, Black Square Caravan) with VarDetect: the generator switch is
  `L:var_GeneratorSwitch` 0 = centre, 1 = RESET, 2 = TRIP (the manual lists only 1 and 2), spring
  loaded; the aircraft sends TOGGLE_ALTERNATOR1 itself when the switch reaches 1 or 2. Sending the
  K event from the dock as well gave two toggles (or the catch-up code toggled back). Working: Press
  by state on `L:var_GeneratorOffIndicator_readonly` (1: hold sets 1, release 0; otherwise: hold
  sets 2, release 0), no K event; the dock capture matches the click's. The 3D switch does not
  move (cosmetic; no variable for it seen). Likely pattern for Black Square's other spring-loaded
  switches (external power 1 / 2, deice 0 / 2 with a momentary 1).
- 2026-12-04, unit + editor tests only: colour bands on face Live value layers (text colour by
  the number as shown, after convert).
- 2026-12-04, unit + editor tests only: level bar Show position (a line at the value, on keys
  and face level layers). Drawn as a polygon like the fill (VSD Craft ignores clip-path), so it
  should look the same on the dock; not yet seen there.
- 2026-12-04, unit + editor tests only: Convert for the shown value (°F / °C, inHg / hPa,
  lb / kg, US gal / litres), on keys and face value layers; "-0" no longer shown.
- 2026-12-04, unit + editor tests only: save history (last 20 per profile in `history\`, beside
  the profiles folder; the pre-history file kept on the first save; identical saves once; not
  loaded as profiles) with a History dialog that opens a version as unsaved changes; Undo / Redo
  (buttons, Ctrl+Z / Ctrl+Y outside text fields; a 0.8 s pause ends a step; across saves and the
  keypad tab). Not yet used by the user.
- 2026-12-01, unit + editor tests only: segment display fonts (DSEG7 / DSEG14 Classic, OFL):
  per-key Font, Value font, Value colour, Unlit segments; face text layers too. Characters the
  7-segment font lacks drawn in the default font; segment fonts scaled to the same capital
  height. Not yet seen on the dock (VSD Craft draws them as paths like all text, so no new
  renderer feature is involved).
- 2026-12-01, user (sim, Caravan): Press by state works (autopilot UP / DN by VS mode).
- 2026-12-01, unit + editor tests only: Press by state (`pressWhen`, Function > By state): cases
  with conditions pick the press, else the key's own; chosen at key down and kept for the
  release (tap / hold and On release included); a case without a press does nothing. Not yet on
  the dock. Same day, user (sim, Caravan): the HDG button sends AP_HDG_HOLD_ON / _OFF by state
  (`L:var_HeadingIndicator_readonly`), but the plain AP_HDG_HOLD toggle works from the dock.
- 2026-12-01, user (sim, Black Square Caravan) with VarDetect: the cabin light key works as a
  click does with two steps in one press: cycle `L:var_CabinLights` 0 / 1, "+ then" sim event
  ELECTRICAL_BUS_TO_BATTERY_CONNECTION_TOGGLE 16, 2. On and off both stick: circuits 59 / 60 and
  LIGHT CABIN / LOGO follow, the bulbs ramp up and down, and the catch-up code sends nothing.
  The event alone, or the L: var alone, gets undone (entry below). Likely pattern for Black
  Square's electrical switches: write the switch L: var and send the event the click sends.
  Multi-value sim events confirmed in the sim by the same test.
- 2026-12-01, user (sim, Black Square Caravan) with VarDetect, compared click vs dock: the cabin
  light switch sends ELECTRICAL_BUS_TO_BATTERY_CONNECTION_TOGGLE 16, 2 and `L:var_CabinLights`
  follows. Writing the L: var instead makes Black Square's catch-up code send CABIN_LIGHTS_SET /
  LOGO_LIGHTS_SET (repeatedly, every ~60 ms) and, on off, switches circuits 59 / 60 off, which a
  click never does: the source of the mismatch. Added (unit + editor tests, not yet in the sim):
  sim events with up to five values (TransmitClientEvent_EX1), Learn fills them all, sim:explore
  `event NAME 16 2`.
- 2026-11-30, unit + editor tests: Level bar on readouts, with Empty at / Full at (also on rotaries,
  over their step's limits). User's choice on the windshield deice switch: annunciation only.
- 2026-11-30, user report: a spring-loaded "hold a position" used as the Hold action of a tap /
  hold key never sent its On release value. Fixed (engine test). Separately, the aircraft (windshield
  deice switch, `L:var_WindshieldDeiceSwitch`) puts a written 2 back to 0 at once: its own code
  holds the switch only while its mouse holds it. Open: what the aircraft watches while held.
- 2026-11-25, user (dock + sim): **confirmed** everything listed as not yet seen: level bars keep
  their rounded ends (face layer and rotary Level bar); Border (tickbox and layer), separators on
  switches and buttons, no-bar values with the sublabel as status; label sizes 40 / 65 and
  sublabels 25; Preview Announcement on the dock, also with MSFS not running; Preview on dock;
  Pause / Break shortcut; readout Show value / State bar; Sends × (DA62 dimmer, tap and ramp);
  Sim paused source.
- 2026-11-25, user (sim, Vixxen): **Learn for sim events confirmed** after the fix: FUEL PUMP 1 and 2
  learned as FUELSYSTEM_PUMP_TOGGLE with values 1 and 2 (events with parameters, EVENT_EX1), and
  sim events still send afterwards. LANE A / LANE B work through the simvar
  RECIP ENG LEFT MAGNETO:1 (found with VarDetect).
- 2026-11-25, user (sim, Vixxen): Learn for events found FUELSYSTEM_PUMP_TOGGLE but not its pump
  number; On release works (SET_STARTER1_HELD 1 / 0). After a Learn, no sim event could be sent
  until VSD Craft restarted. Causes, from the SimConnect library (not yet confirmed in the plugin
  log): (1) an aircraft's events with parameters reach clients as EVENT_EX1 (up to five values),
  and only the plain message (no value) was read; (2) Learn mapped ~2,000 events on the plugin's
  main connection, and SimConnect limits maps per client (TOO_MANY_MAPS / TOO_MANY_EVENT_NAMES), so
  events mapped afterwards (the START key's) failed for the rest of the session. Fixed: Learn
  watches on connections of its own (batches of 800), closed when it ends, so the main connection
  maps nothing for it; both message kinds are read. Unit tests; to be confirmed in the sim.
- 2026-11-25, unit + editor tests only: On release for sim events (user asked: SET_STARTER1_HELD 1
  on press, 0 on release, for the Vixxen's START button).
- 2026-11-25, unit + editor tests only: Learn for sim (K:) events. The sim layer maps every SDK
  catalog event (axis events left out) and adds it, non-maskable, to a watch group while Learn
  listens; the group is cleared afterwards. Events firing in the first second are noise. Also
  `events` in sim:explore. Not yet run against MSFS: whether the sim reports events sent by a
  third-party aircraft's click code to a watching client (VarDetect sees them, e.g.
  K:FUELSYSTEM_PUMP_TOGGLE 1 on the Vixxen's fuel pump 1), and how long mapping ~2,000 events takes.
- 2026-11-25, user (dock, plugin log): **the M18 reports one key at a time.** Holding one key and
  pressing another: with the second key to the right, the dock reported the first released and
  the second pressed 9 ms later, then released about 0.1 s later although still held (log
  14:47:26.700 / .709 / .800, again 14:48:04.901 / .909 / 05.021). With the second key below, the
  second press was not reported at all and the first stayed held. Repeatable. Likely the key
  matrix (rows / columns); not fixable in the plugin, which never hears two keys down. Profiles
  must not rely on two dock keys held together. User's choice for the Vixxen: START POWER as a
  latching key (cycle 0 / 1 on the L: var), switched off by hand after the start.
- 2026-11-17, code review of everything since 2026-10-30 (about 2,500 changed lines; all tests
  also on Node 20.8.1; a spelling and doubled-word scan of code, editor text and docs found
  nothing). Fixed: (1) an announcement played from the editor was hidden by the NOT CONNECTED
  screen and by preview mode; it now shows over them while it plays (engine test). (2) A state-logic
  key with a custom face for one step lost the automatic border on every step; the border now
  follows what was drawn (engine test). (3) keys-helper.ps1 had its Windows line endings changed
  by the Pause edit; restored (only the Pause lines differ from the version tested in flight).
  Checked, no change needed: press handling (tap / hold, ramps, springs, swallowed presses),
  level bar geometry, preview siloing, the editor's save rules, revert and prefill tracking, the
  server's change protection. Still assumed: pause state unknown until the first change after
  connecting; Pause key and the dock-side items in editor-test.md 11-16.
- 2026-11-17, editor test + screenshots: library redesign (user): closed on load, faces A-Z under
  category / key type headings, details of the selection below (summary from the key, inline
  rename, category, notes, Insert, Delete); generated descriptions dropped from the shipped library.
- 2026-11-17, editor test + screenshots: wording sweep (user): shorter labels and buttons; notes
  under fields became tooltips on the label (dotted underline); explanatory paragraphs trimmed.
- 2026-11-17, editor test + screenshot: Aircraft Profile panel (Name, File ID, announcement played
  on the dock, matching by file path, adding the loaded aircraft keeps the list, fallback in a
  corner). File path matching is all the user has needed, add-ons included (user, in the sim).
  The dock playback is not yet seen on the dock.
- 2026-11-17, unit tests + screenshot: Look panel renamed Key Appearance Defaults, grouped Text /
  Bars / Elements, key border colour added, preview labelled.
- 2026-11-17, unit + editor tests: label-only keys at 65; sections renamed Source, Appearance,
  Function; starting functions per type (button: hold a position; toggle: cycle 0, 1). Not yet
  seen on the dock.
- 2026-11-15, unit + editor tests, screenshots: whole-key border (tickbox on the automatic look,
  Border layer in faces). Not yet seen on the dock.
- 2026-11-15, unit tests + screenshots: with no bar, the sublabel takes the bar's place as the
  status (centred on it, size 35).
- 2026-11-15, unit + editor tests: a value can have no status bar ("— (no bar)", look `none`);
  the positions column is now "status bar"; rows without a choice say "as Other values". Not yet
  seen on the dock.
- 2026-11-03, user (sim, XCub) with plugin and explorer logs: AUTOPILOT_VS_SELECTOR is the
  wheel's angle (0-350, 10 per click, wrapping). Writing it does not set the angle: the XCub turns
  a write into a turn the other way, eight times as large (sent prev-10 -> prev+80, prev+10 ->
  prev-80). The plugin sent the right values (prev +-10, after the watch fix). The wheel also
  acts differently by autopilot mode. A smaller write is not proportional either (explorer: 230,
  set 228.75 -> 127.5), so no step or scale gives clean clicks: the XCub's knob code reacts to
  writes in its own way (acceleration, snapping). Conclusion: the selector cannot be driven by
  writes. User's choice: model the autopilot push buttons only.
- 2026-11-03, user report (XCub): a button stepping AUTOPILOT_VS_SELECTOR moved a fixed amount
  whatever the step. Cause found in code: a step or cycle on an input event the key did not read
  was not watched, so it stepped from the key's own displayed value. Fixed (engine test). Not yet
  confirmed in the sim that this was the user's case (it is if the key reads another source).
- 2026-11-03, unit + editor tests: Revert changes per key (back to the saved version, button
  dim without changes, a deleted key restorable from its empty slot); rotary Level bar on the
  automatic look. Not yet seen on the dock.
- 2026-11-03, screenshots + editor test: sublabels at 25 (was 19), layouts re-spaced; face
  designer icon scale and centre buttons. Not yet seen on the dock.
- 2026-11-03, unit tests + screenshots: separator on every key type (switch, button, decorative,
  readout with the value hidden); label, separator and sublabel stacked. Not yet seen on the dock.
- 2026-11-03, editor screenshots only: automatic key labels at size 40 where they fit (two-line
  labels shrink to their space); new Text layers at 40; Look panel separator colour. Not yet seen
  on the dock.
- 2026-11-03, unit tests + editor screenshots: readout / rotary automatic look can hide the value
  and show a state bar from the look per value (before, the look per value only reached faces).
  Not yet seen on the dock.
- 2026-11-03, user (sim, XCub): the G3X touch screen's COM 1 / COM 2 / MIC buttons change no
  input event (sim:explore prints nothing; presumably H: events); COM RECEIVE:n and COM
  TRANSMIT:n follow them. Writing COM RECEIVE directly does nothing. COM1_RECEIVE_SELECT with the
  opposite value works while COM2 MIC is on; with COM1 MIC on it turns the COM1 receiver off
  (not possible on the real panel) and it will not come back on. User's choice: COM keys on the
  XCub are readouts only; the touch screen sets them.
- 2026-11-03, user (sim, CubCrafters XCub): tanks filled to 23 gal in the EFB read 21.5 in
  FUEL LEFT QUANTITY (usable fuel; 1.5 gal per tank unusable), while FUELSYSTEM TANK TOTAL
  QUANTITY:1 / :2 (left / right) read the full 23 like the EFB. The user's key: a level bar on
  FUEL LEFT QUANTITY, full at 21.5 (usable), and a readout on FUELSYSTEM TANK TOTAL QUANTITY:1.
- 2026-11-03, user report: the same simvar read two values (FUEL LEFT QUANTITY 0.0369 vs 9.75).
  Cause: units, "number" vs "gallons"; SimConnect gives a dimensionless request the SI base unit
  (cubic metres: 9.7508 gal x 0.003785 = 0.0369). Now a typed simvar name the SDK knows fills in
  its unit while the unit is still the default "number" (browser test).
- 2026-11-03, user (dock): VSD Craft's renderer ignores SVG clip-path: the level bar's fill
  showed square past the rounded outline on the dock (fine in the editor's browser). Fixed: the
  fill is now the rounded shape cut at the level, drawn as a polygon (engine test checks every
  point lies inside the round ends). Note: icon layers' cropping also uses a clip path, so on the
  dock an icon is not cut at its box; this shows only where an icon's visible parts reach past
  the box (not seen so far, as icon margins are transparent).
- 2026-11-03, unit + browser tests only: Level bar face layer (direction, range, colours, own
  source, colour bands). Engine tests check the fill geometry per direction, clamping, unknown /
  empty values, band choice and validation; the editor test adds one upright with a band. Not yet
  seen on the dock (see the entry above: it did not honour the clip path).
- 2026-11-01, unit + browser tests only: "Sim paused" source (`{ "sim": "paused" }`, 1 in any
  pause, from Pause_EX1 flags). No simvar or event reports active pause in the MSFS 2024 SDK
  (catalog search); MOTION SIMULATION also drops in menus and RTC. Known gap as for stopwatches:
  unknown until the first pause change after connecting. Also fixed a race in the editor test
  (Learn positions could poll before the test set the starting position).
- 2026-11-01, user report: the Pause key gave "unknown key". It has no plain scancode (an E1
  sequence), so it was not in the table. Now sent as virtual key 0x13 with scancode 0x45 (as
  AutoHotkey does); PrtSc added as extended 0x37. Unit tested only; whether MSFS takes this
  Pause is to be seen on the PC.
- 2026-11-01, user test (DA62, sim): LIGHTING_PANEL_LIGHT_INTENSITY reads 0-100 (75 when part
  dimmed) but is set 0-1 (set 50: full; set 0.5: half). Added "Sends ×" (`scale`) to actions;
  engine tests cover a tap and a ramp. Not yet tried on the dock.
- 2026-11-01, user report (DA62): Learn always caught PROCEDURE_ELEVATOR_TRIM, which stays 0.
  Cause (from the code): Learn subscribes to every input event, and a newly subscribed event's
  first report counted as a change even when it only reported its current value. Fix: Learn
  reads every event's value first and counts only reports that differ (browser test covers an
  unchanged report before the real move). Assumed, to confirm in the sim: the trim event reports
  its unchanged value; if Learn still catches it, it really changes (the plugin log lists
  ignored first reports under "learn").
- 2026-11-01, unit + browser tests only (not yet on the dock or in the sim): key editor redesign
  (`key-editor-schema.md`). Migration of armable, ramp, hold-to-reset and ramping readouts
  (`migrate.js`); N-step state logic; tap / hold with a 400 ms default, action lists, repeating
  holds and ramps; save rules per type; preview mode siloed from the sim (engine tests: no press
  reaches the fake sim while previewing). Editor e2e drives the new sections, Learn positions,
  Fill from the SDK, a 3-step logic key, tap / hold on the engine, a rotary, save rules and
  Preview on dock. To check on the dock: the shipped C172's stopwatch (tap / hold) and dimmers
  (rotary) behave as before; your Documents profile and library are converted when read and
  written in the new form on the next save.
- 2026-11-01, review: the editor's status poll (every 1.5 s) re-bound the Look panel's listeners
  each time since the 2026-10-30 file split, so one font or colour change saved many times over
  after a while. Fixed (bound once at start-up).
- 2026-10-30, user (dock + sim): keyboard shortcuts work; armable annunciators, dimmers (step,
  wrap, ramp) and the customisation features work in flight with no blockers.
- 2026-10-30, code review (unit + browser tests; all tests also run on Node 20.8.1, VSD Craft's
  version, downloaded from nodejs.org): fixed the editor API accepting requests from any website
  open in the browser (now needs the editor's header and a localhost Host); an unreadable
  library / settings / keypad file being silently replaced (now kept aside); invalid match
  patterns breaking aircraft matching; a press whose release never came eating the next release;
  ramp timing order; fast simvars redrawing every sim frame (now at most 10 per second, the last
  value always drawn). Refactored without behaviour change: key presses through one dispatcher,
  one face drawing path, the editor split into ordered scripts, dead code removed. Not covered
  (cannot run here): the keyboard helper on Windows. Known gap: the sim's pause state is only known
  after the first pause change since connecting.
- 2026-10-30: the user's C172 profile is now the shipped one (cleaned: the XPDR mode readout's
  leftover armable fields removed, its bars made explicit; NOSE DN label; "Auxiliary" spelling).
  Tests run on fixed copies in `test/fixtures/profiles`. Shipped library items are now refreshed
  from the plugin on start (their ids name a page and slot, which changed meaning).
- 2026-10-30, user test (dock + sim, C172 G1000): **full C172 milestone.** The user's profile (4
  pages: Primary, Radio Stack, Autopilot, Auxiliary) works end to end: keypads and the VFR key,
  the one-key stopwatch (hold reset), and the stopwatch stopping in every pause (Pause_EX1 fix
  confirmed). The autopilot page uses plain buttons on the G1000's AS1000_AUTOPILOT_*_PFD input
  events; the user chose no annunciators there (the PFD shows the modes); armable keys stay for
  aircraft with older autopilots.
- 2026-10-30, user test (dock + sim): stopwatch starts and stops, follows sim rate, and its time
  survives turning VSD Craft off and on. It did NOT stop in active pause: SIMULATION TIME keeps
  running then. Fixed in code (unit tests only): stopwatches now also follow the Pause_EX1
  system event (any pause flag stops them). Added: start / stop with hold to reset on one key.
- 2026-10-30, user (dock + sim, C172 G1000): keypads work and set every value with no tweaking:
  XPNDR_SET as BCD, COM_STBY_RADIO_SET_HZ, COM2_STBY_RADIO_SET_HZ, NAV1/2_STBY_SET_HZ.
- 2026-10-30, from the SDK lists: there is no VFR event or simvar; a VFR button sets the VFR code
  (XPNDR_SET 1200 / 7000). Added as the keypad's VFR key (unit tests only).
- 2026-10-30, unit + browser tests only: editable keypad layout (keypad.json, Keypad tab),
  per-key send pathway overriding a preset's, "Try it". Fixed: keypad values were rounded to whole
  numbers (fine for Hz events, wrong for MHz written to a simvar).
- 2026-10-30, unit + browser tests only: dock stopwatches (`dockvars.js`, sim-time counting,
  saved in dock-state.json) and keypads (`keypad.js`: presets XPDR / COM / NAV standby, custom).
  Unverified in the sim: that SIMULATION TIME stops while paused; that XPNDR_SET (BCD),
  COM_STBY_RADIO_SET_HZ, COM2_STBY_RADIO_SET_HZ and NAV1/2_STBY_SET_HZ set the C172's G1000.
- 2026-10-30, unit + browser tests only: keyboard shortcut presses (`keys.js`, PowerShell helper
  `keys-helper.ps1` sending scancodes with SendInput, MSFS brought to the front first). The helper
  could not be run here (no PowerShell): untested on Windows, both that it starts and that MSFS
  takes scancode input from SendInput. The plugin log shows "keys ready" when the helper started.
- 2026-10-30, unit + browser tests only: value units, separator, step wrap and hold-to-ramp, and
  cycle from an unlisted value going to the next value above (was: back to the first).
- 2026-10-30, unit + browser tests only: Decorative key type.
- 2026-10-30, unit + browser tests only: Sublabel face layers with their own source.
- 2026-10-30, dock + sim (user test, C172 G1000): writing TRANSPONDER STATE:1 from a press works
  and the sim (and G1000) keeps the mode, although the 2024 SDK lists it as not settable. Bar
  layers with fixed looks and per-value readout faces work as intended. User note: this sets the
  mode in one press, which the real G1000 only allows through its XPDR softkey menu.
- 2026-10-30, unit + browser tests only: bar layers with a fixed look (green / white / red / clear).
- 2026-10-30, unit + browser tests only: presses can write a simvar (`press.var`, SimConnect
  SetDataOnSimObject as float64). Not yet run against MSFS. The 2024 SDK lists TRANSPONDER STATE
  as not settable; whether the sim (and the C172's G1000) keeps a written value is to be tried
  with the editor's Set button.
- 2026-10-29, user report, fixed (unit + browser tests): sublabels did not show on keys with a
  custom face; faces now have a Sublabel layer, every new face includes it (movable), and typing a
  sublabel adds it to older faces. Drawn tiles of every type draw sublabels (rechecked).
- 2026-10-29, unit + browser tests only: "or" sources on armable steps (activeOr / armedOr).
- 2026-10-29, from the MSFS 2024 SDK docs: Browse catalogs now hold all 1,660 SDK simvars and
  2,098 key events (`scripts/build-catalog.py`). All hand-picked names exist in the SDK. The SDK
  describes AUTOPILOT APPROACH ARM/ACTIVE as GPS flight-plan approach states; for an ILS,
  AUTOPILOT APPROACH CAPTURED (localizer within 5°) looks like the "active" signal. Untested in the sim.
- 2026-10-29, user report, fixed (browser test): choosing "Send a sim event" fell back to Nothing
  (an empty event name was read as no action). Saving with no event name is now refused.
- 2026-10-29, unit + browser tests only: Switch (armable) key type (active / armed / otherwise
  ladder, white armed bar, armed PNG = clear icon with filled bar) and ⓘ help. Not yet on the dock
  or in the sim; that the ARM/ACTIVE simvars behave as expected in the C172's G1000 is unverified.
- 2026-10-29, dock + sim (user test): the COM1 audio key works as proposed: reads `COM RECEIVE:1`,
  press holds `AS1000_COM_1_MIDCOM` at 1 and releases to 0; the bar follows the panel LED.
- 2026-10-29, dock + sim (user test): a hold repeat of about 130-140 ms or faster keeps a G1000
  softkey held; slower and it drops. Probably true of all softkeys; not known for other holdable
  inputs (C172 START held fine at 250 ms).
- 2026-10-29, unverified (catalog from SDK knowledge, not tested in the sim): autopilot simvars
  added for armed/active states (ALT/APR/GS arm and active, PIT, BANK, max bank, NAV source, CDI
  GPS/NAV, TO/GA) and on/off/set events for each mode. Use Test in Browse to confirm per aircraft.
- 2026-10-29, proposed (confirmed by the user test above): the G1000 audio panel COM1 key lights
  from simvar `COM RECEIVE:1` (bool); the softkey input event `AS1000_COM_1_MIDCOM` is only
  1 while pressed. Proposed key: read `COM RECEIVE:1`, press holds the input event at 1, releases
  to 0. Added COM RECEIVE / TRANSMIT simvars and COM1/2_RECEIVE_SELECT to the catalogs.
- 2026-10-29, unit test only: status screens (NOT CONNECTED, loading) sway back and forth while up;
  slide amplitude 24 -> 32.
- 2026-10-28, user test of editor round 3 (Windows, dock + sim): NAV1 lookups from the simvar
  catalog, swap events, a Chrono LOCAL TIME key and a custom library category work. Reported and
  since fixed in code (unit + browser tests only, not yet on the dock): face designer layers jumping
  to the top-left, library categories repeated (overlapping redraws), "null" beside the empty-key
  button. Changed on request: default font Barlow Condensed Bold, fixed bar geometry with corner
  9.5, category dropdown with an automatic Groups category, drop outlines for groups, a sliding
  splash, Sublabel on every key type, insert asks only about input events the aircraft lacks.
- 2026-10-28, dock + sim (user follow-up test, plugin log): START repeat works (the Asobo C172 still
  drops briefly to BOTH between repeats, then cranks again; accepted). BAROMETRIC syncs the
  altimeter. An SVG with an embedded PNG draws on the device. Panel-wide text drawn as if the keys
  touched was hard to read (fixed: the canvas now includes the gaps). The stale path fix did not
  work: asking the sim for the path right after a title change returns the *old* path (log
  10:50:46, 10:50:59). Fixed by ignoring a path equal to the one in use at the title change until a
  different one arrives; unit tested with the exact sequence.
- 2026-10-28, dock (user photo + editor screenshot): the editor works on the user's PC (profiles,
  library, face designer, preview). Mismatch found: on the dock, text sits about half a line higher
  than in the preview. Cause (inferred): VSD Craft's SVG renderer ignores `dominant-baseline`, which
  browsers honour. Fixed by drawing all text as outlines from a bundled font (same shapes
  everywhere); to recheck on the dock. Embedded `<image>` and `clipPath` do render on the dock.
- 2026-10-28, unit + browser tests only: editor (`test/editor.e2e.js` against a fake sim). Not yet
  run on the user's PC. Unverified there: Documents folder location (OneDrive may redirect it),
  port 8765 free, `openUrl` from the round button.
- 2026-10-28, dock + sim (user test, plugin log): Phase 2 works. node-simconnect 4.2.1 runs on VSD
  Craft's Node 20.8.1. All C172 keys control the cockpit, stay in sync and update instantly;
  setting input events works for every switch. Paging, generic fallback and restarts work.
  COM_STBY_RADIO_SWAP works. Found: (1) holding ENGINE_MAGNETO_1 at 4 from the dock does not keep
  START: the sim drops it to BOTH after a few seconds, like a single click; (2) on aircraft change
  the old aircraft's path was paired with the new title for about 2.5 s (log 06:54:29). Both fixed
  in code, unit tested, to recheck on the device.
- 2026-10-28, unit tests only: Phase 2 engine and profiles (`test/engine.test.js`, fake sim):
  state display, press-sends-but-icon-follows-sim, cycle/step/hold actions, magneto stops,
  paging on round buttons, only active page watched, generic fallback, N/A for missing sources,
  offline state. Not yet run on the dock with MSFS. Unverified in the sim: setting input events
  other than the avionics buses, holding ENGINE_MAGNETO_1 at 4 (START), COM_STBY_RADIO_SWAP,
  node-simconnect on VSD Craft's Node 20.8.1.
- 2026-10-28, sim: explorer run in the C172 G1000 and the Black Square Caravan. Input event
  listing, live change reports and `set` all work against MSFS 2024. C172: every control the
  user worked was reported; full re-read found nothing missed. Caravan: standard controls
  reported, Black Square's own systems not at all. See `aircraft/`.
- 2026-10-27, unit test only: input event support and aircraft debounce added to the backend
  (`test/simconnect.test.js`), not yet run against MSFS. `npm run sim:explore` is the tool.
- 2026-10-27, unit test only: `SimConnectBackend` bookkeeping (subscribe, decode, send, exceptions,
  reconnect) against a fake SimConnect handle (`test/simconnect.test.js`). Not run against MSFS.

## Open decisions

- **Node version for the sim link.** Options: (a) pin `node-simconnect@4.1.0` (declares Node 18+);
  (b) try 4.2.1 on 20.8.1 anyway (the engines field is advisory; may just work);
  (c) point `CodePathWin` at a separately installed newer Node. The Phase 1 spike runs on the
  user's own Node (v24), so it does not answer this. Phase 2 runs the backend inside VSD Craft
  and will show whether (b) works; fall back to (a) if not.
