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

test("the private console state is installed together, respects handedness, and clears synchronously", async () => {
  function node() {
    const flags = new Set();
    return {
      children: [], dataset: {}, style: {setProperty() {}},
      classList: {add: flag => flags.add(flag), remove: flag => flags.delete(flag)},
      append(...entries) { for (const entry of entries) { this.children.push(entry); entry.parent = this; } },
      setAttribute() {},
      addEventListener() {},
      removeEventListener() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      focus() {},
      matches() { return false; },
      getBoundingClientRect() { return {width: 400, left: 0}; },
      replaceChildren(...entries) {
        this.children = [];
        for (const entry of entries) { this.children.push(entry); entry.parent = this; }
      },
      remove() {
        if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this);
      }
    };
  }
  let onHandChange;
  const document = {
    documentElement: node(),
    visibilityState: "hidden",
    addEventListener() {},
    createElementNS: () => node()
  };
  const root = node();
  const context = vm.createContext({
    document, AbortController, setTimeout, clearTimeout,
    Activity: {icon: node, spring: () => () => {}},
    ThalamarkUI: {element: node, button: node, input: node},
    AnnotationData: {handKey: "launcher-hand:v1"},
    browser: {
      storage: {
        local: {get: async () => ({["launcher-hand:v1"]: "right"})},
        onChanged: {
          addListener(fn) { onHandChange = fn; },
          removeListener() { onHandChange = undefined; }
        }
      }
    },
    ResizeObserver: class { observe() {} disconnect() {} }
  });
  const source = readFileSync(require.resolve("../../ThalamarkExtension/Resources/private-navigation.js"), "utf8");
  vm.runInContext(source, context);
  const navigation = context.PrivateNavigation.create(root);
  assert.equal(document.documentElement.dataset.appearance, undefined);
  navigation.show({title: "Archive"});
  assert.equal(root.children.length, 0);

  document.visibilityState = "visible";
  navigation.show({title: "Archive", onSearchChange() {}, dotItems: []});
  assert.equal(document.documentElement.dataset.appearance, "archive");
  await Promise.resolve();
  assert.equal(root.children[0].dataset.hand, "right");

  let mainCleaned = false;
  let drawerCleaned = false;
  let sheetCleaned = false;
  navigation.setMain(node(), () => { mainCleaned = true; });
  const [toolbar, canvas, scrim] = root.children[0].children;
  navigation.openDrawer({title: "Archive", sections: [], cleanup: () => { drawerCleaned = true; }});
  assert.equal(toolbar.inert, true);
  assert.equal(canvas.inert, true);
  assert.equal(scrim.hidden, false);
  navigation.closeDrawer();
  assert.equal(toolbar.inert, false);
  assert.equal(canvas.inert, false);
  assert.equal(scrim.hidden, true);
  navigation.open("Settings", "Settings", node(), {cleanup: () => { sheetCleaned = true; }});
  assert.equal(toolbar.inert, true);
  assert.equal(canvas.inert, true);
  navigation.remove();
  assert.equal(mainCleaned, true);
  assert.equal(drawerCleaned, true);
  assert.equal(sheetCleaned, true);
  assert.equal(root.children.length, 0);
  assert.equal(document.documentElement.dataset.appearance, undefined);
  assert.equal(onHandChange, undefined);
});
