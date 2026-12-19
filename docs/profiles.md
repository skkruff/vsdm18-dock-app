# Profile format

One JSON file per aircraft in the user's profile folder (default
`Documents\MSFS Switchboard\profiles`, config `profilesDir`). Normally edited with the editor
(`editor.md`); this is the format underneath. The plugin ships starting profiles in
`plugin/com.m18switchboard.msfs.sdPlugin/profiles/`, copied into the folder only when missing.
Saving a file reloads it on the dock. Adding an aircraft means adding a file; the engine should
not need changing.

```json
{
  "id": "c172-g1000",
  "name": "Cessna 172 SP G1000",
  "match": { "path": ["asobo_c172sp_g1000"], "title": [], "atcModel": [] },
  "pages": [ { "name": "Main", "keys": { "0": { ... }, "1": { ... } } } ]
}
```

- **match**: case-insensitive regexes per aircraft field. `path` is the aircraft.cfg path (best:
  it names the package), `title` the preset/livery title, `atcModel` the ATC model key (e.g.
  `ATCCOM.AC_MODEL C172.0.text`). Any hit selects the profile; the most specific hit wins
  (2026-12-19): a title match beats an ATC model match, which beats a path match; equal hits go
  alphabetically by file. So a variant sharing a folder with another (the Vixxen with analogue
  instruments) gets its own profile by matching its title, while the other matches the folder.
- **banner**: one or two lines announced across the panel when the aircraft loads (e.g.
  `["C172", "G1000"]`), with the MSFS logo icon in the centre key.
- **fallback: true** instead of `match`: used when nothing else matches (the generic profile).
  The page announcement then says NO PROFILE.
- **pages**: page 1 is the main page. The round buttons switch pages (◀ previous, main, next ▶),
  so profiles never spend an LCD key on paging.
- **keys**: slot number (0-14, see `hardware.md`) to key. Slots left out are dark.

## Keys

Any key type can have a `press` (e.g. a QNH readout that syncs the altimeter when pressed).

`fromLibrary` (2026-12-05, editor bookkeeping): the library item a key was inserted from; the
plugin ignores it.

Common fields: `type`, `label` (text for generated tiles; `\n` for a second line), `icon` (icon
library base name, see `icon-index.md`; optional), `read`, `press`.

Text style per key (2026-12-01): `font` (any font in Key Appearance Defaults' list, for all the
key's text), on readouts and rotaries `valueFont` and `valueColor` (the value only), and `unlit`
(a colour: a segment font's unlit segments, drawn dim behind the text). Face text, value and
sublabel layers take `font` and `unlit` too. Fonts `7-Segment`, `7-Segment Bold`,
`7-Segment Bold Italic`, `14-Segment`, `14-Segment Bold`, `14-Segment Bold Italic` (DSEG) look
like segment displays and are scaled so a size gives the same capital height as the other
fonts; characters the 7-segment font lacks (`,` `/` `%`) are drawn in the default font.

| type | Shows | Needs |
|---|---|---|
| `switch` | library icon `<icon>_<state>_<theme>.png`, or a generated tile with a red/green bar | `press` (`read`, `states` for its look) |
| `button` | stateless library icon `<icon>_<theme>.png` or the label | `press` |
| `rotary` | like a readout (a dimmer's or knob's value) | `press` (usually a tap / hold step) |
| `readout` | label and a live value, or a state from `logic`; with `icon`, the top of that library icon above the value | `read` or `logic` |
| `decor` | looks only: icon, or label and `sublabel`, or a `face`; never reads or acts | nothing (no `read` or `press` allowed) |

- **states** (switch): sim value to `on`, `off`, `clear`, `armed` or `none` (no status bar: the
  sublabel takes the bar's place as the status, centred there at size 35; a library icon shows its
  clear version). `otherwise`: state for values not in
  the map. Unknown value (not yet read, sim reconnecting) shows `clear`.
- **logic** (readout; key editor redesign 2026-11-01, replaces the old `armable` type): steps
  checked in order; the first with any condition met decides the look and sublabel, else
  `otherwise`. Any number of steps. A condition is `{ "read": <source>, "is": 1 }` (`is` defaults
  to 1). A condition can add `"and": [{ "read", "is" }, ...]` (2026-12-05): it is met only when
  those hold too, so `"when": [A + and B, C]` reads "(A and B) or C". The same conditions work in
  `pressWhen`. Unknown values do not count. `logicFaces` holds a face per step, keyed `"0"`, `"1"`, ...
  and `"otherwise"`. Library icons have no armed version: armed draws the icon's clear version
  with its bar filled in the armed colour.
  ```json
  { "type": "readout", "label": "APR",
    "logic": { "steps": [
        { "when": [{ "read": { "var": "AUTOPILOT APPROACH ACTIVE", "unit": "bool" } }], "look": "on", "sublabel": "LOC" },
        { "when": [{ "read": { "var": "AUTOPILOT APPROACH ARM", "unit": "bool" } }], "look": "armed", "sublabel": "ARM" } ],
      "otherwise": { "look": "clear" } },
    "press": { "input": "<the APR button's input event>", "hold": 1, "release": 0 } }
  ```
- **Older forms** are converted when read (profiles, library): `armable` (with `armed`,
  `activeOr`, `armedOr`, `sublabels` / `valueFaces` per step) becomes a readout with `logic`;
  a step with `rampMs` becomes tap / hold; a stopwatch with `holdReset` becomes tap / hold; a
  readout whose hold ramps becomes a `rotary`. Files are written in the new form on the next save.
- **text** (readout): sim value to a word shown instead of the number (e.g. magneto `3` -> `BOTH`).
- **sublabel** (any type): a smaller line under the label on drawn tiles. **sublabels**: sim value
  to a sublabel (e.g. `{ "0": "ARM", "1": "OFF" }`); a value not listed shows `sublabel`. Older
  switch profiles with `text` still work (read as `sublabels`); the editor moves it over.
- **decimals**, **pad**: readout number format (`decimals: 3` -> 124.655, `pad: 4` -> 0007).
- **convert** (readouts, rotaries and value layers, 2026-12-04): the number shown in other units:
  `f-c`, `c-f`, `inhg-hpa`, `hpa-inhg`, `lb-kg`, `kg-lb`, `gal-l` (US gallons), `l-gal`, `m-ft`,
  `ft-m` (2026-12-17).
  Decimals apply after converting. **offset** (2026-12-07) is added first: a knob reading 0-50
  for 50-100 °F is `"offset": 50, "convert": "f-c"`. Only the shown number changes: `text` / `states` /
  `sublabels` per value, state logic, `levelMin` / `levelMax` and presses use the sim's value.
- **prefix**, **suffix** (readouts and value layers): units around the value, e.g. `"suffix": "%"`
  -> 75%, `"suffix": "RPM"` -> 2400 RPM, `"prefix": "QNH"` -> QNH 1013. A unit starting with a
  letter or digit gets a space. Not added to words from `text`. Value layers without their own
  source use the key's units unless they set their own.
- **levelBar** (rotary 2026-11-03, readout 2026-11-30; user): `true` draws a level bar in the state
  bar's place, filled by the value between **levelMin** and **levelMax** (empty / full). Without
  them, a rotary uses the `min` and `max` of its step actions, and anything else 0-100.
  **levelShow** `"position"` (2026-12-04): a line where the value is instead of a fill (face level
  layers: `"show": "position"`). The line is about 6 wide, drawn over the outline, in the bar's
  colour (bands included), and stays a whole line at either end.
- **hideValue**, **stateBar** (readout, rotary; user 2026-11-03): the automatic look without the
  number (`"hideValue": true`), and / or with a state bar coloured by `states` / `otherwise` like a
  switch's (`"stateBar": true`). A custom face ignores them (it has its own layers).
- **border** (any type but keypad; user 2026-11-15): `true` draws an outline round the whole key on the
  automatic look, in Key Appearance Defaults' key border colour (white unless changed). A custom face uses a Border layer instead.
- **separator** (any type; user 2026-11-03): `true` draws a line under the label (64 x 7, corner 3.5, in the Look's
  separator colour, which is the readout colour until set).
- **valueIcons** (any type): sim value to a library icon name shown as the whole key, e.g.
  `{ "3": "magneto_both" }`. Values not listed fall back to the normal look.
- **icon on a readout**: the icon's visible content is found automatically, scaled into the top
  of the key, and the value drawn below it.
- **valueFaces** (any type): sim value to a face (below), e.g. a different look per magneto
  position. Wins over valueIcons and the key's face for that value.
- **format**: `"time"` shows seconds since midnight (LOCAL TIME, ZULU TIME) as HH:MM;
  `"duration"` shows seconds as M:SS, or H:MM:SS from an hour (stopwatches).
- **face** (any type, optional): a custom look replacing the automatic one (valueIcons still win
  when they match). `{ "background": "#000000", "layers": [...] }`, layers drawn in order, in key
  units (144 x 144):
  - `{ "kind": "icon", "icon": "set_altimeter", "crop": "auto" | "full", "x", "y", "w", "h" }`:
    icon fitted into the box. Without `icon`, the key's own icon (its on/off/clear version on
    switches). `auto` crops to the icon's visible content.
  - `{ "kind": "text", "text", "x", "y", "size", "color", "w" }`: centred on x, y; shrinks to fit w.
  - `{ "kind": "value", "x", "y", "size", "color", "w", "decimals", "pad", "format", "read" }`: a
    live value. Without `read`, the key's own value (formatted as the key says unless the layer
    sets decimals/pad/format); with `read` (`{ "input" }` or `{ "var", "unit" }`), its own source,
    so one key can show several values.
  - `{ "kind": "sublabel", "x", "y", "size", "color", "w" }`: the key's sublabel for its current
    value (or logic step); defaults to where drawn tiles put it. With `read` (its own source),
    `sublabels` (`{ value: text }`) and an optional fallback `sublabel`, it shows the text for
    that source's value instead, e.g. GPS / VLOC from `GPS DRIVES NAV1`.
  - `{ "kind": "bar", "x", "y", "w", "h", "r", "look" }`: green / red / outline by state, or
    always `look` (`on` green, `armed` white, `off` red, `clear` outline); missing fields use
    the standard bar (x 21.4, y 93.4, w 101.3, h 34.9, corner 9.5). With `read` (2026-12-05) it
    follows its own source instead: `states` (value -> `on` / `armed` / `off` / `clear` / `none`)
    and `otherwise` for other values (default `clear`); clear while the value is not known.
  - `{ "kind": "separator", "x", "y", "w", "h", "r", "color" }`: the separator line, centred on
    x, y (defaults 72, 56, 64 x 7, corner 3.5, readout colour).
  - `{ "kind": "rect", "x", "y", "w", "h", "r", "color" }`: a filled box.
  - `{ "kind": "border", "w", "color", "r" }`: an outline round the whole key (thickness `w`,
    default 3; colour, default the key border colour; corner `r`, default 14).
  - `{ "kind": "level", "x", "y", "w", "h", "r", "dir", "min", "max", "color", "track", "bands", "read" }`:
    a level bar (user, 2026-11-03), an outline filled in proportion to the value between `min`
    (empty, default 0) and `max` (full, default 100). `dir`: `right` (fills from the left, the
    default), `left`, `up` (from the bottom), `down`. `color`: the fill (default the look's green),
    `track`: the outline. `bands`: `[{ "below": 25, "color": "#ffcc00" }, { "below": 10, "color":
    "#ff3b3b" }, { "above": 90, "color": … }]`; the tightest band the value is in sets the fill.
    Without `read` it shows the key's value; with `read`, its own source (e.g. a fuel quantity on a
    fuel pump key). Position defaults to the standard bar; an unknown value shows the outline only.
  - Live value layers (`"kind": "value"`) take `bands` too (2026-12-04): the text's colour, compared
    with the number as shown (after `convert`, the layer's or, showing the key's value, the key's).
  Layers without a `color` follow Key Appearance Defaults (editor). A text-only key with no
  sim source is a `button` with a face.

## Sources (`read`)

- `{ "input": "ELECTRICAL_BATTERY_1" }`: an input event (list them with `npm run sim:explore`).
- `{ "var": "KOHLSMAN SETTING MB:1", "unit": "millibars" }`: a simvar. `unit: "bool"` gives 0/1.
- `{ "timer": "T1" }`: a dock stopwatch's elapsed whole seconds (show with `"format": "duration"`,
  M:SS or H:MM:SS); `{ "timer": "T1", "part": "running" }`: 1 while it runs, else 0. Stopwatches
  are kept by the plugin, count sim time (SIMULATION TIME, follow sim rate; held while the sim
  reports any pause through the Pause_EX1 event, as active pause does not stop SIMULATION TIME;
  ignore jumps over 60 s such as a new flight) and are saved in `dock-state.json` next to the
  profiles folder, so they survive restarts. Keys using the same name share one stopwatch.

- `{ "sim": "paused" }`: 1 while the sim is paused (the pause key, active pause or the menu), else 0
  (from the Pause_EX1 system event). The sim reports it only when it changes, so it is unknown
  (clear) after the plugin connects until the first pause or unpause.

The engine watches only the sources on the page being shown.

## Actions (`press`)

The key never changes on press; it changes when the sim reports the new value.

| press | Does |
|---|---|
| `{ "cycle": [0, 1] }` | sets the input event to the value after the current one in the list (a toggle); from a value not in the list, the next listed value above it |
| `{ "step": 1, "max": 3 }` | current value plus step, held within min/max; nothing at the stop |
| `{ "step": 25, "min": 0, "max": 100, "wrap": true }` | as step; at the stop, goes round to the other end |
| `{ "hold": 4, "release": 3, "repeatMs": 250 }` | sets 4 on key down and 3 on key up (spring-loaded positions). `repeatMs` re-sends 4 while held, for aircraft that drop the position otherwise |
| `{ "set": 2 }` | sets a fixed value |
| `{ "event": "PITOT_HEAT_TOGGLE" }` | sends a classic event, `value` optional |
| `{ "event": "AVIONICS_MASTER_SET", "toggleValue": true }` | sends 1 if the read value is 0, else 0 |
| `{ "event": "ELECTRICAL_BUS_TO_BATTERY_CONNECTION_TOGGLE", "value": [16, 2] }` | several values (up to five), sent together; e.g. Black Square's light switches connect a bus (16) to a battery (2) (user 2026-12-01) |
| `{ "event": "SET_STARTER1_HELD", "value": 1, "release": 0 }` | sends 1 on press and 0 when the key is let go (plain presses; user 2026-11-25) |
| `{ "timer": "T1", "action": "toggle" }` | a dock stopwatch: `toggle` (start / stop), `start`, `stop`, `reset` |
| `{ "keypad": "xpdr" }` | opens a keypad over the dock; the value typed is set on ENT, or as soon as all digits are in. Presets: `xpdr` (4 digits 0-7, XPNDR_SET as BCD; `vfr`: "1200", the code the VFR key sets, changeable e.g. to "7000"), `com1` / `com2` (6 digits, 3 decimals, COM_STBY_RADIO_SET_HZ / COM2_STBY_RADIO_SET_HZ), `nav1` / `nav2` (5 digits, 2 decimals, NAV1/2_STBY_SET_HZ). Your own: `{ "title", "digits", "decimals", "octal", "autoEnter": true, "apply": { "event" \| "var" + "unit" \| "input", "encode": "number" \| "bcd16", "scale" } }`; a preset can be given with overrides as `{ "preset": "com1", "title": "COM1" }`. Missing digits count as zeros (124.8 -> 124.800). A preset's pathway can be replaced on the key, e.g. `{ "preset": "xpdr", "apply": { "input": "XPDR_CODE" } }` (event / var / input replaces the preset's target; encode and scale fill in from the preset). The layout is the keypad layout below. CANCEL or a round button closes it |
| `{ "keys": "Ctrl+Shift+L" }` | presses a keyboard shortcut (Windows), for things MSFS only has key bindings for (flashlight, views). Modifiers go down first (Ctrl, Shift, Alt, Win; RCtrl etc. for right-hand ones) and up last. `"whileHeld": true` keeps the keys down while the dock key is held. MSFS is brought to the front first unless `"focus": false`. Key names: letters, digits, F1-F24, Up/Down/Left/Right, Home, End, PgUp, PgDn, Insert, Delete, Pause (or Break), PrtSc, Esc, Enter, Tab, Space, Numpad0-9, NumpadAdd/Subtract/Multiply/Divide/Decimal/Enter, punctuation, or browser key codes (KeyL) |

**Lists**: `[ action, action ]` does each in order on one press (e.g. two softkeys).

**Run code** (2026-12-17): `{ "code": "H:kas297b_VsButton" }` runs calculator code in the sim
through MobiFlight's WASM module (a free add-on in the Community folder, `mobiflight-event-module`):
H: events and an input event's own actions (`1 (>B:INSTRUMENT_HEADING_BUG_Inc)`), which SimConnect
cannot send itself. A bare `H:name` or `B:name` is wrapped as `(>H:name)`. It goes over
SimConnect (the module's client data channel); the module is asked once per connection whether
it is there, and a key whose module is missing shows the alert.

**Wait** (2026-12-15): `{ "wait": 3000 }` in a list (0-60000 ms): the actions after it run that
much later, e.g. `[{ "set": 1, "var": … }, { "wait": 3000 }, { "set": 0, "var": … }]`. The rest
still runs after a page change (a momentary position is not left set); it is dropped when the
aircraft changes, MSFS closes or a preview shows.

**Tap / hold**: `{ "tap": <action or list>, "hold": <action or list>, "holdMs": 400 }`. The tap
acts on release before `holdMs` (default 400); the hold acts once `holdMs` is reached, and the tap
then doesn't. Without `tap`, a short press does nothing. A hold action with `repeatMs` repeats
every that many ms while held; a repeating `step` ramps (counts from the value it last sent;
with `wrap` it turns back at the ends). Examples:

- dimmer: `{ "tap": { "step": 25, "min": 0, "max": 100, "wrap": true }, "hold": { "step": 5, "min": 0, "max": 100, "wrap": true, "repeatMs": 100 } }`
- stopwatch on one key: `{ "tap": { "timer": "T1", "action": "toggle" }, "hold": [{ "timer": "T1", "action": "stop" }, { "timer": "T1", "action": "reset" }], "holdMs": 1000 }`

A spring-loaded `{ "hold": 4, "release": 3 }` (a number) is not tap / hold: it holds a position
while the key is down.

**Press by state** (`pressWhen`, user 2026-12-01): a list of cases checked in order, each
`{ "when": [{ "read": <source>, "is": 1 }], "press": <press> }`. The first case with any of its
conditions met (`is` defaults to 1) gives the press, which can be anything `press` can (tap /
hold included); if none is met, or its sources aren't known yet, the key's own `press` acts. A
case without `press` does nothing in that state. The press is chosen when the key goes down and
kept for its release. Example, an autopilot UP button:

```json
"pressWhen": [{ "when": [{ "read": { "var": "AUTOPILOT VERTICAL HOLD", "unit": "bool" } }], "press": { "event": "AP_VS_VAR_INC" } }],
"press": { "event": "AP_PITCH_REF_INC_UP" }
```

**Sends ×** (`"scale": 0.01` on a cycle / step / hold / set action): for controls set in other units
than they report. The DA62's LIGHTING_PANEL_LIGHT_INTENSITY reads 0-100 but is set 0-1, so
`{ "step": 10, "min": 0, "max": 100, "scale": 0.01 }` steps from 50 to 60 and sends 0.6. Steps,
limits and the key's value stay in the units read; ramps are scaled the same way.

cycle/step/hold/set act on `press.var` (a simvar written directly, e.g.
`{ "var": "TRANSPONDER STATE:1", "unit": "number" }`), else `press.input`, else the key's
`read.input`. A simvar is only written when named in `press.var`. The sim keeps writes only to
simvars it lets clients set (the SDK's "settable"), and an aircraft's avionics may put their own
value back. Cycle and step start from the written simvar's current value (it is watched).

## Keypad layout (`keypad.json`)

One layout for every keypad, next to the profiles folder; without the file the built-in one is
used. Edited in the editor's "Keypad (all keypads)" tab. `{ "keys": { slot: key } }`, keys of type
`keypad` with a `role`: `digit` (+ `digit`: "0"-"9"), `ent`, `del` (last digit), `clr` (all
digits), `cancel`, `vfr` (sets the keypad's VFR code), `title` (title, value now below), `now`,
`typed` (a `digit` "9" key is VFR on keypads with a VFR code unless it has `"vfr": false`); plus `label`, `sublabel`,
`icon`, `face` like any key (a face's value layers show the role's text). `decor` keys may sit
in it too. Built-in (the user's layout, 2026-12-05): 1 2 3, typed, ENT / 4 5 6, title, CANCEL /
7 8 9, 0, DEL. `"locked": false` while its editing is unlocked in the editor (locked when missing). Keys that
do nothing at the moment are dimmed. The round buttons always close the keypad.
