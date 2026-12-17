// Drives SimConnectBackend with a fake SimConnect handle. Checks our bookkeeping (definitions,
// requests, decoding, events, reconnect); says nothing about how MSFS itself behaves.
const assert = require('assert');
const { EventEmitter } = require('events');
const path = require('path');
const pluginDir = path.join(__dirname, '..', 'plugin', 'com.m18switchboard.msfs.sdPlugin', 'plugin');
const { SimConnectBackend } = require(path.join(pluginDir, 'sim', 'simconnect'));
const { RawBuffer, SimConnectPeriod } = require(path.join(pluginDir, 'node_modules', 'node-simconnect'));

class FakeHandle extends EventEmitter {
  constructor() { super(); this.calls = []; this.sendId = 100; }
  rec(name, args) { this.calls.push([name, ...args]); return this.sendId++; }
  subscribeToSystemEvent(...a) { return this.rec('subscribeToSystemEvent', a); }
  addToDataDefinition(...a) { return this.rec('addToDataDefinition', a); }
  requestDataOnSimObject(...a) { return this.rec('requestDataOnSimObject', a); }
  clearDataDefinition(...a) { return this.rec('clearDataDefinition', a); }
  mapClientEventToSimEvent(...a) { return this.rec('mapClientEventToSimEvent', a); }
  transmitClientEvent(...a) { return this.rec('transmitClientEvent', a); }
  transmitClientEventEx(...a) { return this.rec('transmitClientEventEx', a); }
  requestSystemState(...a) { return this.rec('requestSystemState', a); }
  enumerateInputEvents(...a) { return this.rec('enumerateInputEvents', a); }
  getInputEvent(...a) { return this.rec('getInputEvent', a); }
  setInputEvent(...a) { return this.rec('setInputEvent', a); }
  setDataOnSimObject(...a) { return this.rec('setDataOnSimObject', a); }
  subscribeInputEvent(...a) { return this.rec('subscribeInputEvent', a); }
  unsubscribeInputEvent(...a) { return this.rec('unsubscribeInputEvent', a); }
  addClientEventToNotificationGroup(...a) { return this.rec('addClientEventToNotificationGroup', a); }
  setNotificationGroupPriority(...a) { return this.rec('setNotificationGroupPriority', a); }
  clearNotificationGroup(...a) { return this.rec('clearNotificationGroup', a); }
  mapClientDataNameToID(...a) { return this.rec('mapClientDataNameToID', a); }
  addToClientDataDefinition(...a) { return this.rec('addToClientDataDefinition', a); }
  requestClientData(...a) { return this.rec('requestClientData', a); }
  setClientData(...a) { return this.rec('setClientData', a); }
  // The MobiFlight module's commands as strings, and its answer on the response area.
  mfCommands() { return this.calls.filter(c => c[0] === 'setClientData').map(c => c[6].toString('utf8').replace(/\0[\s\S]*$/, '')); }
  mfAnswer(text) {
    const req = this.calls.find(c => c[0] === 'requestClientData')[2];
    const b = Buffer.alloc(256); b.write(text);
    this.emit('clientData', { requestID: req, data: new RawBuffer(b) });
  }
  last(name) { return this.calls.filter(c => c[0] === name).pop(); }
  close() { this.closed = true; this.emit('close'); }
  defIdFor(name) { return this.calls.filter(c => c[0] === 'addToDataDefinition' && c[2] === name).pop()[1]; }
  data(name, buf) { this.emit('simObjectData', { requestID: this.defIdFor(name), data: new RawBuffer(buf) }); }
}
const int32 = v => { const b = Buffer.alloc(4); b.writeInt32LE(v); return b; };
const float64 = v => { const b = Buffer.alloc(8); b.writeDoubleLE(v); return b; };
const str256 = s => { const b = Buffer.alloc(256); b.write(s, 'latin1'); return b; };
const recvOpen = { applicationName: 'KittyHawk', applicationVersionMajor: 12, applicationVersionMinor: 1,
  applicationBuildMajor: 1, applicationBuildMinor: 0 };
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Real path from the user's log (AircraftLoaded event form).
const C172_PATH = 'd:\\mfs2024\\official2024\\onestore\\asobo-aircraft-c172sp-as1000\\simobjects\\airplanes\\asobo_c172sp_g1000\\presets\\asobo\\c172sp_avionics_passengers\\config\\aircraft.cfg';

(async () => {
  let handle = new FakeHandle();
  const learnHandles = []; // watch connections for Learn (observeEvents) get their own handles
  const openFn = async name => (/Learn/.test(name) ? { recvOpen, handle: learnHandles[learnHandles.push(new FakeHandle()) - 1] } : { recvOpen, handle });
  const sim = new SimConnectBackend({ openFn, aircraftDebounceMs: 20, pathWaitMs: 150 });
  const seen = { connected: 0, disconnected: 0, aircraft: [], exceptions: [] };
  sim.on('connected', () => seen.connected++);
  sim.on('disconnected', () => seen.disconnected++);
  sim.on('exception', e => seen.exceptions.push(e));
  sim.onAircraftChanged(a => seen.aircraft.push(a));

  // Subscribing before connect is allowed; registration happens on connect.
  const got = [];
  const unsub = sim.subscribe([{ name: 'LIGHT LANDING', unit: 'bool', type: 'bool' },
    { name: 'KOHLSMAN SETTING MB:1', unit: 'millibars', type: 'number' }], (n, v) => got.push([n, v]));
  await sim.connect();
  assert.strictEqual(seen.connected, 1);
  assert.ok(handle.calls.some(c => c[0] === 'subscribeToSystemEvent' && c[2] === 'AircraftLoaded'));
  // Pause state (Pause_EX1 flags) for the stopwatches: active pause does not stop SIMULATION TIME.
  const pauseId = handle.calls.find(c => c[0] === 'subscribeToSystemEvent' && c[2] === 'Pause_EX1')[1];
  const pauses = [];
  sim.on('pause', f => pauses.push(f));
  handle.emit('event', { clientEventId: pauseId, data: 4 });
  handle.emit('event', { clientEventId: pauseId, data: 0 });
  handle.emit('event', { clientEventId: 999, data: 1 });
  assert.deepStrictEqual(pauses, [4, 0], 'active pause, then running');
  assert.ok(handle.calls.some(c => c[0] === 'addToDataDefinition' && c[2] === 'TITLE' && c[3] === null));
  const req = handle.calls.find(c => c[0] === 'requestDataOnSimObject' && c[2] === handle.defIdFor('LIGHT LANDING'));
  assert.strictEqual(req[4], SimConnectPeriod.SIM_FRAME, 'per-frame check');
  assert.strictEqual(req[5], 1, 'but only sent when changed');

  handle.data('LIGHT LANDING', int32(1));
  handle.data('KOHLSMAN SETTING MB:1', float64(1013.25));
  assert.deepStrictEqual(got, [['LIGHT LANDING', true], ['KOHLSMAN SETTING MB:1', 1013.25]]);

  // A late subscriber gets the current value immediately.
  const late = [];
  sim.subscribe([{ name: 'LIGHT LANDING', unit: 'bool', type: 'bool' }], (n, v) => late.push(v));
  assert.deepStrictEqual(late, [true]);

  // Title, model and file path arrive separately (as seen in MSFS 2024) and are announced once.
  assert.ok(handle.calls.some(c => c[0] === 'requestSystemState' && c[2] === 'AircraftLoaded'));
  handle.data('TITLE', str256('C172SP G1000 Passengers'));
  handle.data('ATC MODEL', str256('ATCCOM.AC_MODEL C172.0.text'));
  await sleep(5);
  handle.emit('systemState', { requestID: handle.last('requestSystemState')[1], dataString: C172_PATH });
  await sleep(40);
  assert.strictEqual(seen.aircraft.length, 1, 'announced once, after things settle');
  assert.deepStrictEqual(seen.aircraft.pop(),
    { title: 'C172SP G1000 Passengers', atcModel: 'ATCCOM.AC_MODEL C172.0.text', path: C172_PATH });

  // Picking another aircraft (as in the user's 2026-10-28 log): title and model change first, the
  // new path arrives seconds later. The old C172 path must never be paired with the Caravan.
  handle.data('TITLE', str256('Black Square Caravan'));
  handle.data('ATC MODEL', str256('ATCCOM.AC_MODEL C208.0.text'));
  assert.strictEqual(handle.last('requestSystemState')[2], 'AircraftLoaded', 'asks for the new path');
  // The sim answers with the old aircraft's path, in its relative form (user log 2026-10-28).
  handle.emit('systemState', { requestID: handle.last('requestSystemState')[1],
    dataString: 'SimObjects\\Airplanes\\asobo_c172sp_g1000\\presets\\asobo\\c172sp_avionics_passengers\\config\\aircraft.CFG' });
  await sleep(80);
  assert.strictEqual(seen.aircraft.length, 0, 'waits for the new path');
  handle.emit('eventFilename', { clientEventId: 1, fileName: 'bksq\\aircraft.cfg' });
  await sleep(40);
  assert.deepStrictEqual(seen.aircraft.splice(0),
    [{ title: 'Black Square Caravan', atcModel: 'ATCCOM.AC_MODEL C208.0.text', path: 'bksq\\aircraft.cfg' }]);

  // If no different path comes (a livery of the same aircraft), the last path stands.
  handle.data('TITLE', str256('Black Square Caravan, other livery'));
  await sleep(200);
  assert.deepStrictEqual(seen.aircraft.splice(0),
    [{ title: 'Black Square Caravan, other livery', atcModel: 'ATCCOM.AC_MODEL C208.0.text', path: 'bksq\\aircraft.cfg' }]);

  // Input events: list (two pages), subscribe, change, get, set.
  const listing = sim.listInputEvents();
  const listReq = handle.last('enumerateInputEvents')[1];
  handle.emit('inputEventsList', { requestID: listReq, entryNumber: 0, outOf: 2,
    inputEventDescriptors: [{ name: 'ELECTRICAL_Avionics_Bus_1', inputEventIdHash: 11n, type: 0 }] });
  handle.emit('inputEventsList', { requestID: listReq, entryNumber: 1, outOf: 2,
    inputEventDescriptors: [{ name: 'ELECTRICAL_Avionics_Bus_2', inputEventIdHash: 22n, type: 0 }] });
  assert.deepStrictEqual((await listing).map(e => e.name), ['ELECTRICAL_Avionics_Bus_1', 'ELECTRICAL_Avionics_Bus_2']);
  const inputSeen = [];
  const unsubInput = sim.subscribeInput(['ELECTRICAL_Avionics_Bus_1'], (n, v) => inputSeen.push([n, v]));
  assert.strictEqual(handle.last('subscribeInputEvent')[1], 11n);
  handle.emit('subscribeInputEvent', { inputEventIdHash: 11n, type: 0, value: 1 });
  handle.emit('subscribeInputEvent', { inputEventIdHash: 11n, type: 0, value: 1 });
  assert.deepStrictEqual(inputSeen, [['ELECTRICAL_Avionics_Bus_1', 1]], 'repeats of the same value are dropped');
  const getting = sim.getInput('ELECTRICAL_Avionics_Bus_2');
  handle.emit('getInputEvent', { requestID: handle.last('getInputEvent')[1], type: 0, value: 0 });
  assert.strictEqual(await getting, 0);
  sim.setInput('ELECTRICAL_Avionics_Bus_2', 1);
  assert.deepStrictEqual(handle.last('setInputEvent').slice(1), [22n, 1]);
  assert.throws(() => sim.setInput('NOPE', 1), /unknown input event/);
  unsubInput();
  assert.strictEqual(handle.last('unsubscribeInputEvent')[1], 11n);

  // Events are mapped once, sent each time; exceptions name what they were about.
  sim.send({ event: 'LANDING_LIGHTS_TOGGLE' });
  sim.send({ event: 'LANDING_LIGHTS_TOGGLE' });
  assert.strictEqual(handle.calls.filter(c => c[0] === 'mapClientEventToSimEvent').length, 1);
  assert.strictEqual(handle.calls.filter(c => c[0] === 'transmitClientEvent').length, 2);
  const mapId = 100 + handle.calls.findIndex(c => c[0] === 'mapClientEventToSimEvent');
  handle.emit('exception', { exception: 7, exceptionName: 'NAME_UNRECOGNIZED', sendId: mapId });
  assert.deepStrictEqual(seen.exceptions.pop(), { name: 'NAME_UNRECOGNIZED', about: 'event LANDING_LIGHTS_TOGGLE' });

  // Watching sim events (Learn for events, user 2026-11-25): on connections of its own, in batches,
  // closed afterwards; the main connection maps nothing (it ran out of maps, user report).
  {
    const got = [];
    const mainMaps = handle.calls.filter(c => c[0] === 'mapClientEventToSimEvent').length;
    const names = Array.from({ length: 1700 }, (_, i) => `EV_${i}`).concat(['FUELSYSTEM_PUMP_TOGGLE']);
    const stop = sim.observeEvents(names, (n, v, p) => got.push([n, v, p]));
    await sleep(50);
    assert.strictEqual(learnHandles.length, 3, '1,701 events: three watch connections of up to 800');
    assert.strictEqual(handle.calls.filter(c => c[0] === 'mapClientEventToSimEvent').length, mainMaps, 'nothing mapped on the main connection');
    const pumpHandle = learnHandles.find(h => h.calls.some(c => c[0] === 'mapClientEventToSimEvent' && c[2] === 'FUELSYSTEM_PUMP_TOGGLE'));
    const pumpId = pumpHandle.calls.find(c => c[0] === 'mapClientEventToSimEvent' && c[2] === 'FUELSYSTEM_PUMP_TOGGLE')[1];
    assert.ok(pumpHandle.calls.filter(c => c[0] === 'addClientEventToNotificationGroup').every(c => c[3] === false), 'not maskable: the event still reaches the sim');
    pumpHandle.emit('event', { groupID: 1, clientEventId: pumpId, data: 0 });
    pumpHandle.emit('eventEx1', { groupID: 1, clientEventId: pumpId, data: [1, 0, 0, 0, 0] });
    pumpHandle.emit('eventEx1', { groupID: 1, clientEventId: pumpId, data: [4294967295, 2, 0, 0, 0] });
    assert.deepStrictEqual(got.map(g => [g[0], g[1]]), [['FUELSYSTEM_PUMP_TOGGLE', 0], ['FUELSYSTEM_PUMP_TOGGLE', 1], ['FUELSYSTEM_PUMP_TOGGLE', -1]], 'plain and extended events; first parameter, signed');
    assert.deepStrictEqual(got[2][2], [-1, 2, 0, 0, 0], 'all parameters');
    stop();
    assert.ok(learnHandles.every(h => h.closed), 'watch connections closed');
    pumpHandle.emit('eventEx1', { groupID: 1, clientEventId: pumpId, data: [3, 0, 0, 0, 0] });
    assert.strictEqual(got.length, 3, 'nothing after stopping');
    sim.send({ event: 'SET_STARTER1_HELD', value: 1 });
    assert.strictEqual(handle.last('mapClientEventToSimEvent')[2], 'SET_STARTER1_HELD', 'the main connection still maps and sends its own events');
    // Several values (user, 2026-12-01): sent with the extended call; one value in a list, plainly.
    sim.send({ event: 'ELECTRICAL_BUS_TO_BATTERY_CONNECTION_TOGGLE', value: [16, 2] });
    const ex = handle.last('transmitClientEventEx');
    assert.deepStrictEqual(ex.slice(3), [1, ex[4], 16, 2], 'priority group, flags, then the values');
    sim.send({ event: 'FUELSYSTEM_PUMP_TOGGLE', value: [2] });
    assert.strictEqual(handle.last('transmitClientEvent')[3], 2);
    // Negative values (review 2026-12-05): two's complement, as the sim sends them; node-simconnect
    // writes unsigned and would throw on -1.
    sim.send({ event: 'AP_VS_VAR_SET_ENGLISH', value: -500 });
    assert.strictEqual(handle.last('transmitClientEvent')[3], 4294966796);
    sim.send({ event: 'X', value: [-1, 2] });
    assert.deepStrictEqual(handle.last('transmitClientEventEx').slice(5, 7), [4294967295, 2]);
    sim.send({ event: 'X', value: 2.7 });
    assert.strictEqual(handle.last('transmitClientEvent')[3], 2, 'whole numbers');
    for (const v of [4294966796, 4294967295, 2]) Buffer.alloc(4).writeUInt32LE(v, 0); // all writable
  }

  // Writing a simvar: one data definition per variable, reused, value as a float64.
  sim.setVar({ name: 'TRANSPONDER STATE:1', unit: 'number' }, 4);
  sim.setVar({ name: 'TRANSPONDER STATE:1', unit: 'number' }, 3);
  const defs = handle.calls.filter(c => c[0] === 'addToDataDefinition' && c[2] === 'TRANSPONDER STATE:1');
  assert.strictEqual(defs.length, 1, 'definition reused');
  const sets = handle.calls.filter(c => c[0] === 'setDataOnSimObject');
  assert.strictEqual(sets.length, 2);
  assert.strictEqual(sets[1][1], defs[0][1], 'written through that definition');
  assert.strictEqual(sets[1][3].buffer.getBuffer().readDoubleLE(0), 3);
  const setId = 100 + handle.calls.lastIndexOf(sets[1]);
  handle.emit('exception', { exception: 20, exceptionName: 'DATA_ERROR', sendId: setId });
  assert.deepStrictEqual(seen.exceptions.pop(), { name: 'DATA_ERROR', about: 'set TRANSPONDER STATE:1 (number) to 3' });

  // One-shot read.
  const p = sim.read({ name: 'LIGHT NAV', unit: 'bool', type: 'bool' });
  handle.data('LIGHT NAV', int32(0));
  assert.strictEqual(await p, false);

  // Unsubscribing the last listener stops the request.
  const kohlsmanDef = handle.defIdFor('KOHLSMAN SETTING MB:1');
  unsub();
  assert.ok(handle.calls.some(c => c[0] === 'requestDataOnSimObject' && c[1] === kohlsmanDef && c[4] === SimConnectPeriod.NEVER));
  assert.ok(handle.calls.some(c => c[0] === 'clearDataDefinition' && c[1] === kohlsmanDef));

  // Disconnect clears state; reconnect re-registers what is still subscribed.
  handle.emit('quit');
  assert.strictEqual(seen.disconnected, 1);
  assert.strictEqual(sim.connected, false);
  handle = new FakeHandle();
  await sim.connect();
  const names = handle.calls.filter(c => c[0] === 'addToDataDefinition').map(c => c[2]);
  assert.deepStrictEqual(names.sort(), ['ATC MODEL', 'LIGHT LANDING', 'TITLE']);
  handle.data('TITLE', str256('Black Square Caravan'));
  handle.data('ATC MODEL', str256('ATCCOM.AC_MODEL C208.0.text'));
  await sleep(200);
  assert.strictEqual(seen.aircraft.length, 1, 'aircraft announced again after reconnect');
  assert.throws(() => sim.setInput('ELECTRICAL_Avionics_Bus_2', 1), /unknown input event/, 'input list dropped on disconnect');

  // Calculator code through MobiFlight's WASM module (user, 2026-12-17): the channel is mapped on
  // first use; a ping first (once per connection), then the command, each followed by a dummy.
  {
    const run = sim.runCode('(>H:kas297b_VsButton)');
    assert.deepStrictEqual(handle.calls.filter(c => c[0] === 'mapClientDataNameToID').map(c => c[1]), ['MobiFlight.Command', 'MobiFlight.Response']);
    assert.deepStrictEqual(handle.mfCommands(), ['MF.Ping', 'MF.DummyCmd'], 'ping first');
    handle.mfAnswer('MF.Pong');
    await run;
    assert.deepStrictEqual(handle.mfCommands().slice(2), ['MF.SimVars.Set.(>H:kas297b_VsButton)', 'MF.DummyCmd']);
    assert.ok(handle.calls.filter(c => c[0] === 'setClientData').every(c => c[5] === 256 && c[6].length === 256), '256-byte strings');
    await sim.runCode('(>H:kas297b_ArmButton)');
    assert.deepStrictEqual(handle.mfCommands().slice(4), ['MF.SimVars.Set.(>H:kas297b_ArmButton)', 'MF.DummyCmd'], 'no second ping');
    // Without the module: no answer, a clear error.
    handle.close();
    handle = new FakeHandle();
    await sim.connect();
    await assert.rejects(sim.runCode('(>H:x)'), /MobiFlight's WASM module does not answer/);
    assert.ok(!handle.mfCommands().some(c => c.startsWith('MF.SimVars.Set')), 'nothing run without the module');
  }
  sim.close();

  console.log('simconnect: PASS');
})().catch(e => { console.error('simconnect: FAIL', e); process.exitCode = 1; });
