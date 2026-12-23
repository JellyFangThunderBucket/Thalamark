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
    style: {
      setProperty(name, value) { this[name] = value; },
      removeProperty(name) { delete this[name]; }
    },
    parentNode: null, children: [],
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
  const launchers = [];
  const hooks = {};
  let nativeSelection = null;
  let selectionClears = 0;
  const document = {
    body: node(), documentElement: node(true), createElement: () => node(),
    addEventListener: (event, callback) => events.set(event, callback),
    getSelection: () => nativeSelection
  };
  const window = {};
  window.top = window;
  const location = {href: url};
  let load = () => Promise.resolve({enabled: true, records});
  const context = vm.createContext({
    document, window, location, URL, crypto, innerWidth: 400, innerHeight: 800,
    CSS: {highlights}, Highlight: fallback ? undefined : Set,
    Solstice: {tokens: {active: "#9DD9D2"}},
    setTimeout(callback) { timers.push(callback); }, clearTimeout() {}, setInterval() {},
    requestAnimationFrame() { return 1; },
    addEventListener(type, callback) { events.set(type, callback); },
    MutationObserver: class { observe() {} disconnect() {} },
    Activity: {
      panels: {search: "Search", notebook: "Notebook"},
      fit() {}, styles() {},
      create(drawer, {onSelect}) {
        const shell = node();
        shells.push(shell);
        const launcher = {shell, drawer, select: onSelect, expanded: false, show() {}, expand(value) { this.expanded = value; }};
        launchers.push(launcher);
        return launcher;
      }
    },
    Anchors: {
      makeIndex: () => ({text: "ab"}),
      capture: (_, range) => range.toString() === "a" ? records[0].anchor : null,
      resolver: () => anchor => ({start: anchor.start}),
      ranges: (_, position) => fallback
        ? [{getClientRects: () => [{left: 4, top: 4, right: 24, bottom: 24, width: 20, height: 20}]}]
        : [position.start]
    },
    browser: {
      runtime: {id: extension.id, getURL: path => "safari-web-extension://test/" + path,
        sendMessage: message => message.type === "page.tab" ? Promise.resolve({id: 1}) : load(),
        onMessage: {addListener: handler => { hooks.message = handler; }}},
      storage: {onChanged: {addListener: handler => { hooks.changed = handler; }}}
    }
  });
  for (const filename of ["annotations.js", "content.js"]) {
    const source = readFileSync(join(__dirname, "../../ThalamarkExtension/Resources", filename), "utf8");
    vm.runInContext(source, context);
  }
  const settle = () => new Promise(setImmediate);
  await settle();
  return {document, events, timers, hooks, shells, launchers, location, settle,
    ranges: () => [...(highlights.get("thalamark-annotations") ?? [])],
    colors: highlights,
    setLoad: callback => { load = callback; },
    clearCount: () => selectionClears,
    chooseSelection(value) {
      const text = {isConnected: true};
      const range = {startContainer: text, startOffset: 0, endContainer: text, endOffset: 1,
        cloneRange() { return {...this}; }, toString() { return "a"; }};
      nativeSelection = value ? {rangeCount: 1, isCollapsed: false, getRangeAt: () => range,
        removeAllRanges() { selectionClears++; }} : null;
      events.get("selectionchange")();
    }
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

test("drawer height follows the active frame and resets on a panel switch", async () => {
  const {hooks, launchers} = await fixture();
  await hooks.message({type: "ui.toggle"}, extension);
  const [launcher] = launchers;
  await launcher.select("search");
  const token = launcher.drawer.children[0].src.split("/").at(-2);
  const height = "--thalamark-drawer-content-height";
  const resize = {type: "ui.resizeDrawer", token, height: 245};
  await hooks.message({...resize, token: undefined}, extension);
  assert.equal(launcher.drawer.style[height], undefined);
  await hooks.message(resize, extension);
  assert.equal(launcher.drawer.style[height], "245px");

  await launcher.select("notebook");
  assert.equal(launcher.drawer.style[height], undefined);
  await hooks.message(resize, extension);
  assert.equal(launcher.drawer.style[height], undefined);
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

test("native selection collapses the tools while retaining the selection for a reopened composer", async () => {
  const {hooks, launchers, chooseSelection, clearCount} = await fixture();
  await hooks.message({type: "ui.toggle"}, extension);
  const [launcher] = launchers;
  assert.equal(launcher.expanded, false);
  launcher.expand(true);
  chooseSelection(true);
  assert.equal(launcher.expanded, false);
  assert.equal(launcher.shell.isConnected, true);
  await hooks.message({type: "ui.saved"}, extension);
  assert.equal(clearCount(), 0);
  chooseSelection(false);
  const capture = await hooks.message({type: "ui.selection"}, extension);
  assert.deepEqual(capture.anchor, records[0].anchor);
});
