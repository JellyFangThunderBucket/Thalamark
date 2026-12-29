const {test} = require("node:test");
const assert = require("node:assert/strict");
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
