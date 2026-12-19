# Switchboard editor

A web page served by the plugin while VSD Craft runs. Open it with
**http://localhost:8765/** in your browser, or **hold the middle round button for 1.5 s**.

It edits the profile files in your profile folder (default
`Documents\MSFS Switchboard\profiles`; the editor's header shows the profile in use, and the
plugin log shows the folder). Saving updates the dock within a second. Redeploying the plugin
never touches this folder: shipped profiles are copied in only when you don't have them yet.

## The screen

- **Header**: profile picker, New / Duplicate / Delete (keeps a `.bak`), Save (Ctrl+S), sim status
  and which profile the dock is using.
- **Undo / Redo** (header, Ctrl+Z / Ctrl+Y or Ctrl+Shift+Z outside text fields; inside one they
  undo typing as usual): every edit since the profile was opened, across saves and the keypad
  tab. Edits less than 0.8 s apart (typing a label) are one step. Undo back to what is saved and
  "unsaved changes" goes away.
- **History** (header): the last 20 saved versions of the profile, kept by the plugin in
  `history\<profile>\` beside the profiles folder (the version on disk before the first save is
  kept too). **Open** shows one in the editor, on the same page and key, as unsaved changes: Save
  to keep it, Undo to go back.
- **Aircraft Profile** (matching, 2026-12-19: **Add loaded variant** adds the loaded aircraft's
  title; a title match wins over a folder match, for variants sharing a folder): name, File ID, the two announcement lines shown when the aircraft loads
  (**Preview Announcement** plays it on the dock, sliding as on loading), and the file paths it
  matches (part of the aircraft's path, e.g. its folder; one per line). "Add loaded aircraft" adds the loaded aircraft's folder, keeping the others. Title and ATC model matching still
  work in profile files but show only for a profile that uses them (file path is enough, even for
  third-party aircraft: user, 2026-11-17). **Fallback** (bottom corner): used when no other
  profile matches.
- **Key Appearance Defaults**: the font and colours of every key the plugin draws (not PNG icons),
  grouped as **Text** (font, labels, sublabels, readout values), **Bars** (on, off, armed) and
  **Elements** (separator, key border), with a preview. Bar and readout colours start as measured
  from your icons (`master_battery`, `set_altimeter`); ↺ goes back to the starting colour. Labels
  are drawn at 40 where they fit (65 when the label is all a key shows), sublabels at 25. Saved in
  `settings.json` next to the profiles folder.
- **Pages**: tabs (the first is the main page; "● on dock" marks the page the dock shows), add,
  rename, reorder, delete, and "Show on dock". **Preview on dock** shows the profile being
  edited (saved or not) on the dock, with the preview values, cut off from the sim even when its
  aircraft is loaded: presses on the dock never reach the sim (the round buttons page, keypads
  open). Edits and the page you pick follow on the dock; keys not finished yet are left off, with
  the reason. **Stop preview** goes back to the sim. To try presses against the sim, save and use
  the profile with preview off.
- **Dock picture**: drawn by the plugin itself, so it looks exactly like the dock. If the page is
  the one on the dock, keys show live sim values.
  - Click to select, Ctrl/Shift-click for several, drag to move/swap.
  - Ctrl+C / Ctrl+V copy and paste, also between pages and profiles. Delete removes.
- **Inspector** (right): everything about the selected key.
  - **Type** (key editor redesign, 2026-11-01, the user's schema in `key-editor-schema.md`):
    **Switch / toggle** (positions you can see; any number of them), **Button** (something you
    push), **Rotary** (a dimmer or knob over a range: tap steps, hold ramps), **Readout /
    annunciator** (shows the sim's value or a state), **Decorative** (looks only). Below it three
    foldable sections: **Source**, **Appearance**, **Function**, then
    Preview. Changing type keeps everything until you save (flip back and forth freely); settings
    the new type doesn't use are listed and removed at save. Choices another one covers are
    dimmed with the reason (e.g. the label under a PNG icon).
  - **Decorative**: label, icon, sublabel and face only, for panel titles or artwork; the
    information and press sections are hidden.
  - **State logic** (readouts; replaces Switch (armable)): steps checked top to bottom, the first
    with any of its conditions met decides the look (green, white, red, clear) and sublabel, else
    "otherwise". Any number of steps; "+ or" adds a condition with its own source and value (any
    one is enough); "+ and" inside a condition adds one that must hold as well (also in By state);
    ↑ ↓ reorder. Faces and Preview are per step. Keys saved as Switch (armable) open as a readout
    with two steps.
  - **Positions / Per value** table: one row per sim value with its **status bar** (green, white,
    red, clear, or "— (no bar)": the sublabel then stands in for the bar, centred in its place
    at size 35; "as Other values" follows Other values), sublabel, the text shown
    instead of the number (readouts) and an icon for the whole key. **Fill from SDK** fills it
    from the values the SDK lists for a simvar (e.g. transponder mode 0 off ... 4 alt);
    **Learn positions** records the values while you move the control in the cockpit, then Done.
    A switch with no press yet gets a cycle through what was found.
  - **ⓘ** next to a label explains it: hover for the text, click to keep it open.
  - Label and icon (picker shows your library; switch icons use their on/off/clear versions).
  - Source: an input event or a simvar and unit.
    - **Learn**: click it, then move the control in the cockpit. If several controls change at
      once, you choose which one from the list.
    - **Browse…** (input events): every input event of the loaded aircraft with its current value,
      searchable.
    - **Browse…** (simvars): every simvar in the MSFS 2024 SDK (about 1,700) by category with
      descriptions and units, common ones first (★), searchable ("nav1", "fuel", "heading"); **Test** reads one from the sim to check this
      aircraft has it. Any other name (also L:vars) can be typed in.
  - Sim events for presses: **Learn** (click the control in the cockpit: the event it sends, with
    its values, e.g. FUELSYSTEM_PUMP_TOGGLE 1 for pump 1, or 16, 2 for a bus and a battery; **Value**
    takes several separated by commas, up to five; whatever fires in the first second is
    ignored as noise, axis events are left out; several candidates: you choose). **On release**
    sends the event again with another value when you let go (e.g. SET_STARTER1_HELD 1, then 0). **Browse…** lists every key event in the MSFS 2024 SDK (about 2,100,
    common ones first) with what value it takes; **Send** fires one now so
    you can see what it does.
  - Look per value (switch), icon per value (e.g. the magneto icons).
  - **Sublabel** (any key type): a smaller line under the label, either fixed or per sim value
    (e.g. ARM / OFF on the standby battery). A per-value sublabel wins; the fixed one covers the
    rest.
  - Value text per value (readouts): a word instead of the number (e.g. magneto 3 -> BOTH).
  - **Revert** (under the key editor): the key back to how it was when last saved; dim
    while it has no changes. On an empty slot it brings back a key deleted since the save.
  - **On the key** (readouts and rotaries): **Show value**, **Level bar** (readouts and
    rotaries: filled by the value between **Empty at** and **Full at**, in the state bar's place; a
    rotary's ends default to its step's minimum and maximum, a readout's to 0 and 100; **Show**:
    Fill, or Position for a line where the value is; face level layers have the same choice),
    **State bar** (coloured by the
    look per value, e.g. a COM receive readout: label, OFF sublabel, green bar) and
    **Separator** (a line under the label). Dimmed when the key has a custom face, which has its
    own layers.
  - **Border** (On the key, every type): a white outline round the whole key on the automatic
    look; a custom face uses a Border layer.
  - **On the key** on switches, buttons and decorative keys: **Separator**, a line under the label
    (dimmed when a PNG icon fills the key or the key has a custom face).
  - **Value**: decimals / padding, show as, **Offset** (added first) and **Convert** (the number shown in other units, e.g.
    °F → °C; per-value tables, level bar ends and presses stay in the sim's units), **Unit
    before / after** (e.g. QNH, %, RPM).
  - Step actions: **Wrap**. A dimmer is a Rotary: tap steps, hold repeats a smaller
    step ("Repeat (ms)", ms), counting from the value it last sent.
  - **Sim paused** (a Source choice): 1 in any pause (pause key, active pause, menu), else 0;
    unknown until the first pause change after the plugin connects.
  - **Dock stopwatch** (a Source choice): name (keys with the same name share one) and what to show
    (elapsed time, or running 1 / 0). **Stopwatch control** (an action): start / stop, reset,
    start, stop; the whole stopwatch on one key is tap start / stop, hold stop then reset. The library has a ready group: time, start/stop, reset.
  - **Open a keypad** (an action): a preset (transponder code, COM1/2 or NAV1/2 standby; guessed
    from what the key reads) or your own (digits, decimals, 0-7 only, set when all digits are in,
    and the event, simvar or input event it sets, as a number times a factor or as BCD).
    "Preview keypad" previews it. The library has XPDR and COM / NAV standby
    keys with keypads, for any aircraft. **Send**: the event, simvar or input event it
    sets and how (number times a factor, or BCD), shown for presets too and changeable, with
    "Reset to preset"; **Try it** sends some digits now, as ENT would.
- **Keypad (all keypads)** tab, after the page tabs: the one keypad layout every keypad uses, laid
  out on the dock picture like a page. Each key is a **Keypad key** with a role (digit, ENT, DEL,
  CLR, CANCEL, VFR, title, value now, digits typed) and the usual label, sublabel, icon and face.
  On a transponder keypad the 9 key is VFR (sets the VFR code, 1200 unless the keypad key says
  e.g. 7000); untick "VFR on transponders" on the 9 to keep it a plain 9.
  Save stores it for all profiles (`keypad.json`); "Reset to built-in" goes back. The layout is **locked** until you click **Unlock** above the keys (2026-12-05;
  **Lock** puts it away again, saved in `keypad.json`): while locked, its keys cannot be edited,
  moved, pasted over or deleted. Each keypad's preset, title and send pathway stay on the key that
  opens it. Missing digits
  or ENT are listed as warnings.
  - **Press a keyboard shortcut**: type it ("Ctrl+Shift+L") or click **Record** and press it;
    "While held" keeps the keys down while the dock key is held; "Focus MSFS" (on by
    default) makes sure the keys go to the sim. **Send now** tries it. Shortcuts the browser keeps
    (Ctrl+W, Ctrl+T, Ctrl+N) can't be recorded: type them.
  - **Function** (what a press does): a new key starts as a button that holds a position while
    pressed; made a Toggle it starts with toggle / cycle 0, 1, a Rotary with step 25 on a tap and
    10 every 100 ms on a hold (only while that starting press is untouched). With a **simvar
    source** (A: or L:), toggle / step / set / spring-loaded actions act on that simvar too
    (2026-12-17): those with no target of their own, or still following the previous simvar
    source; back to an input event source takes them back. A target set by hand stays. Choices: toggle / cycle, step (min / max, wrap), set, hold a position while pressed
    (spring-loaded, with release value and repeat), a sim event, a keyboard shortcut, a keypad or
    a stopwatch control. **+ then** adds another action done after it (e.g. two softkeys).
    **Run code (H: event)** (2026-12-17): an H: event by the name the manual gives
    (`H:kas297b_VsButton`) or other calculator code, through MobiFlight's free WASM module;
    **Send now** runs it and says if the module is missing.
    **Wait** (an action, 2026-12-15) makes the actions after it run that many ms later, e.g. a
    momentary switch: set 1, Wait 3000, set 0. They still run after a page change; if the
    aircraft changes or MSFS closes they are dropped.
    **Hold action**: a tap and a hold do different things. A tap acts when you let
    go before the hold time (400 ms unless changed, "Hold time (ms)"); the hold acts at the hold
    time, so the two never both happen. A hold action can repeat while held. Without a hold
    action a press acts at once. **Acts on** chooses what toggle / step / hold / set change: an
    input event (a cockpit control), or a **simvar written directly** (Browse, unit, and **Set**
    to write a value once and read it back: "kept" or "the sim did not keep it"). Simvars marked
    [settable] in Browse are the ones the SDK says can be set. **Sends ×** scales the value sent
    for controls set in other units than they read (DA62 panel light: reads 0-100, set 0-1,
    so 0.01); set it on both the tap and the hold. **By state** does something different
    depending on a sim state: numbered cases, each with conditions (any one met is enough, like
    state logic) and its own press, checked from the top; **Otherwise** is the key's normal
    press. A case left at Nothing does nothing in that state. The case is picked when the key
    goes down, so a key that changes its own state finishes the press it started.
  - **Font** (Appearance): a font for all the key's text, and **Unlit segments** (a colour, for
    7-Segment and 14-Segment fonts: the segments that are off, drawn dim behind the text, like
    a real display). Readouts and rotaries also have **Value font** and **Value colour** under
    Value. Face text, value and sublabel layers have their own font and unlit segments.
  - **Face (optional)**: design the key's look yourself from layers drawn in order: a library
    icon (cropped to its content or whole, fitted into a box you place), your own text, live
    values (the key's own, or each from its own source), a state bar (green / red / outline) and
    coloured boxes, and the sublabel (a Sublabel layer shows the key's sublabel for its current
    value or step). A **State bar** layer can follow the key's state, show a fixed look, or follow
    **its own source** (a look per value of that source, and Other values). A Sublabel layer can also have its own source, like a live value: text per value of that
    source, plus text for other values. A State bar layer either follows the key's state or always shows green, white,
    red or clear ("shows"), e.g. a different bar on each per-value face of a readout. Every new face includes one, placed where drawn tiles put it; the designer
    shows "SUBLABEL" there until the key has one, so it can be moved. Typing a sublabel adds the
    layer to an older face that lacks it. **Level bar** layer: a bar filled by the value, across or upright (direction: fills left to
    right, right to left, bottom to top, top to bottom; turning it upright moves it to the key's
    right edge), "empty at" / "full at", fill and outline colours, the key's value or its own
    source, and optional colour bands ("+ colour band": below or above a value, e.g. yellow below
    25, red below 10). **Live value** layers have colour bands too: the text changes colour below
    or above a number, compared as shown (after convert, so °C on a °F knob). "+ Value face" adds a separate face shown for one sim value (e.g. per
    switch position). Drag on the big preview to move
    the selected layer, or type positions (key units 0-144). A **Border** layer outlines the whole key (thickness,
    colour, corner). **↔ centre** / **↕ centre** on each
    layer put it in the middle of the key. Icon layers have a **scale** (% of the key's width; the
    icon's box keeps its shape and centre) instead of width and height. Use it to put a PNG above a readout,
    or make a clean text-only key when the library has no suitable PNG. "Remove face" goes
    back to the automatic look.
  - Preview value: type a value to see that look.
  - JSON: the key as JSON.
  - An empty key shows **Add key** (and Paste when something is copied).
- **Library** (right column, closed on load): key faces with their titles, A–Z, under headings by
  category (with every group also under **Groups**), by key type, or none (A–Z), chosen beside the
  search. Click a face to see it below: its name and category (both editable there), what each key
  reads, its values and what a press does (worked out from the key), your notes, and **Insert** /
  **Delete**. Double-click inserts; drag a face onto the dock picture (dashed outlines show where it
  lands: yellow for empty, orange for a key it replaces). **Save to library** saves the selected
  keys (several make a group). Keys inserted from the library remember their item (`fromLibrary`
  on the key): saving them again offers **Update "‹item›"** (the default, when the selection is
  all of that item's keys) or **Save as a new item**. A shipped item updated this way keeps your
  keys across plugin updates. If the item works one input event the loaded aircraft doesn't have,
  Insert offers this aircraft's equivalent. Deleting a shipped item keeps it deleted; new shipped
  items arrive with updates. The library is `library.json` next to the profiles folder.

## Saving rules

A save is refused, with the reason, until every key has what its type needs: a switch, button or
rotary something to do when pressed; a readout a source or state logic; a decorative key something
on its face (label, icon, sublabel or face). The plugin also refuses invalid profiles (e.g. an event
with no name). The file on disk is unchanged until it saves cleanly. Settings the key's type
doesn't use are removed at save.
