const {test} = require("node:test");
const assert = require("node:assert/strict");
const A = require("../../ThalamarkExtension/Resources/annotations.js");
const D = require("../../ThalamarkExtension/Resources/annotation-drafts.js");
const Activity = require("../../ThalamarkExtension/Resources/activity.js");

test("the launcher offers precisely six annotation and navigation tools", () => {
  assert.deepEqual(Object.values(Activity.primary), ["Annotate", "Highlight", "Underline", "Notebook", "Search", "Settings"]);
  for (const legacy of ["bookmarks", "reading", "info", "share"]) {
    assert.ok(Activity.panels[legacy]);
    assert.equal(Object.hasOwn(Activity.primary, legacy), false);
  }
});

test("drawer resize directions mirror with handedness and selection handles retain their space", () => {
  assert.equal(A.handKey, "launcher-hand:v1");
  assert.equal(A.validHand("left"), true);
  assert.equal(A.validHand("right"), true);
  assert.equal(A.validHand("center"), false);
  assert.equal(Activity.drawerDelta("left", 60), 60);
  assert.equal(Activity.drawerDelta("right", -60), 60);
  const button = {left: 8, right: 56, top: 610, bottom: 658};
  const handle = {left: 20, right: 29, top: 614, bottom: 630};
  assert.deepEqual(Activity.selectionClearance(button, [handle], 10), {lift: 60, blocked: false});
  assert.deepEqual(Activity.selectionClearance(button, [{...handle, left: 140, right: 160}], 10),
    {lift: 0, blocked: false});
  assert.deepEqual(Activity.selectionClearance({...button, top: 20, bottom: 68},
    [{...handle, top: 22, bottom: 34}], 10), {lift: 10, blocked: true});
});

test("a spring retains momentum when reversed and settles without drift", () => {
  let state = {position: 0, velocity: 0};
  for (let i = 0; i < 6; i++) state = Activity.springStep(state.position, state.velocity, 1, .016);
  assert.ok(state.position > 0 && state.position < 1);
  assert.ok(state.velocity > 0);
  const previous = state.position;
  state = Activity.springStep(state.position, state.velocity, 0, .016);
  assert.ok(Math.abs(state.position - previous) < .18);
  for (let i = 0; i < 70; i++) state = Activity.springStep(state.position, state.velocity, 0, .016);
  assert.deepEqual(state, {position: 0, velocity: 0});
});

test("an annotation draft retains its selected quote and does not erase a newer revision", async () => {
  const values = {};
  const storage = {
    async get(key) { return {[key]: values[key]}; },
    async set(items) { Object.assign(values, structuredClone(items)); },
    async remove(key) { delete values[key]; }
  };
  const url = "https://example.test/article";
  const key = A.draftKey(url);
  const selection = {url, title: "Article", anchor: {start: 0, end: 4, prefix: "", suffix: "", exact: "Text"}};
  const input = {id: crypto.randomUUID(), panel: "annotations", fields: {style: "note", mark: "gold", note: "Unfinished"}, selection};
  const first = D.write(key, input, storage);
  await first.saved;
  const reopened = await D.read(key, url, storage);
  assert.deepEqual(reopened.selection, selection);
  assert.equal(reopened.fields.note, "Unfinished");
  assert.equal(await D.read(key, "https://other.test/", storage), null);
  const second = D.write(key, {...input, fields: {style: "underline", note: "Newer draft"}}, storage);
  await second.saved;
  await D.clear(key, first.draft.stamp, storage);
  assert.equal((await D.read(key, url, storage)).fields.note, "Newer draft");
  await D.clear(key, second.draft.stamp, storage);
  assert.equal(await D.read(key, url, storage), null);
});
