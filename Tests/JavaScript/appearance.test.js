const {test} = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const vm = require("node:vm");
require("../../ThalamarkExtension/Resources/solstice.js");

test("appearance falls back safely and sounds are opt-in", () => {
  assert.deepEqual(Solstice.normalize(), {theme: "solstice", sound: false});
  assert.deepEqual(Solstice.normalize({theme: "unknown", sound: "true"}), {theme: "solstice", sound: false});
  assert.deepEqual(Solstice.normalize({theme: "pixel", sound: true}), {theme: "pixel", sound: true});
});

test("appearance applies changes immediately without stale initial storage reads", async () => {
  let resolve, listener;
  global.browser = {storage: {local: {get: () => new Promise(r => { resolve = r; })},
    onChanged: {addListener: fn => { listener = fn; }}}};
  const colors = {};
  const root = {dataset: {}, style: {setProperty: (name, value) => {colors[name] = value;}}};
  try {
    const preference = Solstice.watch(root);
    assert.equal(root.dataset.theme, "solstice");
    listener({[Solstice.themeKey]: {newValue: {theme: "pixel", sound: true}}}, "local");
    assert.equal(root.dataset.theme, "pixel");
    assert.equal(colors["--solstice-paper"], "#FFF6E5");
    resolve({[Solstice.themeKey]: {theme: "solstice"}});
    await Promise.resolve();
    assert.deepEqual(preference(), {theme: "pixel", sound: true});
    listener({[Solstice.themeKey]: {newValue: undefined}}, "local");
    assert.equal(colors["--solstice-paper"], Solstice.tokens.paper);
    assert.equal(preference().sound, false);
  } finally { delete global.browser; }
});

test("feedback never creates audio for untrusted or muted actions", () => {
  let count = 0;
  global.AudioContext = class { constructor() { count++; } };
  try {
    Solstice.feedback({isTrusted: false}, {theme: "pixel", sound: true});
    Solstice.feedback({isTrusted: true}, {theme: "pixel", sound: false});
    Solstice.feedback({isTrusted: true}, {theme: "solstice", sound: true});
    assert.equal(count, 0);
  } finally { delete global.AudioContext; }
});

test("ordinary trusted controls play a short square-wave click and protected controls stay quiet", async () => {
  const handlers = new Map();
  const lifecycle = new Map();
  const pitches = [];
  const oscillators = [];
  let now = 100;
  let created = 0;
  let closed = 0;
  let disconnected = 0;
  let allow = true;
  let preference = {theme: "pixel", sound: true};
  const signal = () => ({connect() {}, disconnect() { disconnected++; }});
  const parameter = {setValueAtTime() {}, exponentialRampToValueAtTime() {}};
  const context = vm.createContext({performance: {now: () => now},
    addEventListener: (type, action) => lifecycle.set(type, action),
    AudioContext: class {
      constructor() { created++; }
      state = "suspended";
      currentTime = 1;
      async resume() { this.state = "running"; }
      async close() { closed++; }
      createOscillator() {
        return {...signal(), frequency: {setValueAtTime: frequency => pitches.push(frequency)},
          start() { oscillators.push(this); }, stop(end) { this.end = end; }};
      }
      createBiquadFilter() { return {...signal(), frequency: {}}; }
      createGain() { return {...signal(), gain: parameter}; }
    }
  });
  vm.runInContext(readFileSync(require.resolve("../../ThalamarkExtension/Resources/solstice.js"), "utf8"), context);
  const surface = {addEventListener: (type, listener) => handlers.set(type, listener), contains: node => node.inside};
  context.Solstice.bindFeedback(surface, () => preference, () => allow);
  const click = (options = {}, isTrusted = true, type = "click") => {
    const control = {inside: true, matches: () => false, closest: () => null, ...options};
    handlers.get(type)({isTrusted, target: {closest: () => control}});
  };
  click({}, false);
  click({closest: () => ({})});
  click({matches: () => true});
  click({inside: false});
  allow = false;
  click();
  assert.equal(created, 0);

  allow = true;
  click();
  await Promise.resolve();
  assert.equal(created, 1);
  assert.equal(oscillators.length, 1);
  assert.equal(oscillators[0].type, "square");
  assert.deepEqual(pitches, [410, 590]);
  assert.ok(oscillators[0].end > 1 && oscillators[0].end < 1.1);
  oscillators[0].onended();
  assert.equal(disconnected, 3);

  now += 80;
  click({}, true, "change");
  assert.equal(oscillators.length, 2);
  now += 80;
  preference = {theme: "pixel", sound: false};
  click();
  assert.equal(oscillators.length, 2);
  lifecycle.get("pagehide")();
  assert.equal(closed, 1);
});
