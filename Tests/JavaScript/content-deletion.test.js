const {test} = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const vm = require("node:vm");

const url = "https://thalamark.example/article";
const extension = {id: "thalamark"};
const records = ["00000000-0000-4000-8000-000000000000", "11111111-1111-4111-8111-111111111111"]
  .map((id, start) => ({
    id, url, title: "Article", version: 1, note: "", createdAt: "", updatedAt: "",
    anchor: {start, end: start + 1, exact: "ab"[start], prefix: "", suffix: ""}
  }));

function node(connected = false) {
  return {
    style: {}, parentNode: null, children: [],
    get isConnected() { return connected || this.parentNode?.isConnected === true; },
    get childElementCount() { return this.children.length; },
    setAttribute() {},
    attachShadow() {
      const shadow = node();
      shadow.parentNode = this;
      return shadow;
    },
    append(...children) {
      for (const child of children) {
        child.remove();
        child.parentNode = this;
        this.children.push(child);
      }
    },
    remove() {
      if (!this.parentNode) return;
      const siblings = this.parentNode.children;
      siblings.splice(siblings.indexOf(this), 1);
      this.parentNode = null;
    },
    replaceChildren() {
      for (const child of [...this.children]) child.remove();
    }
  };
}

async function fixture({fallback = false} = {}) {
  const events = new Map();
  const timers = [];
  const highlights = new Map();
  const shells = [];
  const hooks = {};
  const document = {
    body: node(), documentElement: node(true), createElement: () => node(),
    addEventListener() {}, getSelection: () => null
  };
  const window = {};
  window.top = window;
  const location = {href: url};
  let load = () => Promise.resolve({enabled: true, records});
  const context = vm.createContext({
    document, window, location, URL, innerWidth: 400, innerHeight: 800,
    CSS: {highlights}, Highlight: fallback ? undefined : Set,
    Solstice: {tokens: {active: "#9DD9D2"}},
    setTimeout(callback) { timers.push(callback); }, clearTimeout() {}, setInterval() {},
    addEventListener(type, callback) { events.set(type, callback); },
    MutationObserver: class { observe() {} disconnect() {} },
    Activity: {
      fit() {}, styles() {},
      create() {
        const shell = node();
        shells.push(shell);
        return {shell, show() {}};
      }
    },
    Anchors: {
      makeIndex: () => ({text: "ab"}),
      resolver: () => anchor => ({start: anchor.start}),
      ranges: (_, position) => fallback
        ? [{getClientRects: () => [{left: 4, top: 4, right: 24, bottom: 24, width: 20, height: 20}]}]
        : [position.start]
    },
    browser: {
      runtime: {id: extension.id, sendMessage: () => load(), onMessage: {addListener: handler => { hooks.message = handler; }}},
      storage: {onChanged: {addListener: handler => { hooks.changed = handler; }}}
    }
  });
  for (const filename of ["annotations.js", "content.js"]) {
    const source = readFileSync(join(__dirname, "../../ThalamarkExtension/Resources", filename), "utf8");
    vm.runInContext(source, context);
  }
  const settle = () => new Promise(setImmediate);
  await settle();
  return {document, events, timers, hooks, shells, location, settle,
    ranges: () => [...(highlights.get("thalamark-annotations") ?? [])],
    colors: highlights,
    setLoad: callback => { load = callback; }
  };
}

test("a committed deletion removes only its highlight and an older load cannot restore it", async () => {
  const {events, timers, hooks, ranges, settle, setLoad} = await fixture();
  assert.deepEqual(ranges(), [0, 1]);

  let finishOldLoad;
  setLoad(() => new Promise(resolve => { finishOldLoad = resolve; }));
  events.get("pageshow")();
  timers.shift()();
  const key = "annotations:v1:" + url;
  hooks.changed({[key]: {newValue: {version: 1, records: [records[1]]}}}, "local");
  assert.deepEqual(ranges(), [1]);
  finishOldLoad({enabled: true, records});
  await settle();
  assert.deepEqual(ranges(), [1]);

  const removed = {type: "ui.deleted", url, id: records[1].id};
  hooks.message(removed, {id: "not-thalamark"});
  assert.deepEqual(ranges(), [1]);
  await hooks.message(removed, extension);
  assert.deepEqual(ranges(), []);
});

test("saved highlights restore while the activity bar waits for a Safari action on each visit", async () => {
  const {document, events, timers, hooks, ranges, shells, location, settle} = await fixture();
  assert.deepEqual(ranges(), [0, 1]);
  assert.equal(shells.length, 0);
  assert.equal(document.documentElement.childElementCount, 0);

  await hooks.message({type: "ui.toggle"}, extension);
  assert.equal(shells[0].isConnected, true);
  await hooks.message({type: "ui.toggle"}, extension);
  assert.equal(shells[0].isConnected, false);
  assert.equal(document.documentElement.childElementCount, 0);

  await hooks.message({type: "ui.toggle"}, extension);
  events.get("pagehide")();
  events.get("pageshow")();
  timers.shift()();
  await settle();
  assert.equal(shells[0].isConnected, false);
  assert.deepEqual(ranges(), [0, 1]);

  await hooks.message({type: "ui.toggle"}, extension);
  location.href = "https://thalamark.example/another-article";
  events.get("popstate")();
  timers.shift()();
  await settle();
  assert.equal(shells[0].isConnected, false);
});

test("fallback highlights mount without injecting the activity bar", async () => {
  const {document, hooks, shells} = await fixture({fallback: true});
  assert.equal(document.documentElement.childElementCount, 1);
  assert.equal(shells.length, 0);

  await hooks.message({type: "ui.toggle"}, extension);
  assert.equal(shells[0].isConnected, true);
  await hooks.message({type: "ui.toggle"}, extension);
  assert.equal(shells[0].isConnected, false);
  assert.equal(document.documentElement.childElementCount, 1);
});

test("changing a saved mark replaces the old highlight immediately and bulk deletion clears it", async () => {
  const {hooks, colors} = await fixture();
  const first = {...records[0], mark: "gold", tags: ["notes"]};
  hooks.changed({["annotations:v1:" + url]: {newValue: {version: 1, records: [first, records[1]]}}}, "local");
  assert.deepEqual([...colors.get("thalamark-annotations-gold")], [0]);
  assert.deepEqual([...colors.get("thalamark-annotations")], [1]);
  await hooks.message({type: "ui.deleted", url, ids: [first.id, records[1].id]}, extension);
  assert.equal(colors.size, 0);
});
