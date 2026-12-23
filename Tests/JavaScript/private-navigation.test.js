const {test} = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const vm = require("node:vm");
const {placement} = require("../../ThalamarkExtension/Resources/private-navigation.js");

test("wide viewports display the full cascade, clamped to the selected button", () => {
  assert.deepEqual(placement(1000, 380, [238, 238, 368]), {compact: false, width: 858, left: 142});
  assert.deepEqual(placement(1000, 13, [238, 238]), {compact: false, width: 483, left: 13});
});

test("narrow viewports show the current panel and keep it inside the viewport", () => {
  assert.deepEqual(placement(360, 140, [238, 238]), {compact: true, width: 238, left: 122});
  assert.deepEqual(placement(270, 150, [238, 368]), {compact: true, width: 270, left: 0});
  assert.deepEqual(placement(240, 84, [238]), {compact: false, width: 238, left: 2});
});

test("the private glass and panel state are installed together and cleared synchronously", () => {
  function node() {
    const flags = new Set();
    return {children: [], dataset: {}, style: {setProperty() {}},
      classList: {add: flag => flags.add(flag), remove: flag => flags.delete(flag)},
      append(...entries) { for (const entry of entries) { this.children.push(entry); entry.parent = this; } },
      setAttribute() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      focus() {},
      matches() { return false; },
      getBoundingClientRect() { return {width: 400, left: 0}; },
      replaceChildren() { this.children = []; },
      remove() { this.parent.children = this.parent.children.filter(child => child !== this); }
    };
  }
  const document = {documentElement: node(), visibilityState: "hidden", addEventListener() {}};
  const root = node();
  const context = vm.createContext({
    document, AbortController,
    Activity: {icon: node, spring: () => () => {}},
    ThalamarkUI: {element: node, button: node},
    ResizeObserver: class { observe() {} disconnect() {} }
  });
  const source = readFileSync(require.resolve("../../ThalamarkExtension/Resources/private-navigation.js"), "utf8");
  vm.runInContext(source, context);
  const navigation = context.PrivateNavigation.create(root);
  const commands = [{name: "Files", icon: "folder", menu: true}];
  assert.equal(document.documentElement.dataset.appearance, undefined);
  navigation.show(commands);
  assert.equal(root.children.length, 0);

  document.visibilityState = "visible";
  navigation.show(commands);
  assert.equal(document.documentElement.dataset.appearance, "archive");
  let cleaned = false;
  navigation.open("Files", "Files", node(), {cleanup: () => { cleaned = true; }});
  navigation.remove();
  assert.equal(cleaned, true);
  assert.equal(root.children.length, 0);
  assert.equal(document.documentElement.dataset.appearance, undefined);
});
