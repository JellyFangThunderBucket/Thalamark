const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const base = "../../ThalamarkExtension/Resources";
const A = require(base + "/annotations.js");
const Markdown = require(base + "/note-markdown.js");
const { capture, resolve, ranges } = require(base + "/anchors.js");
const fixture = readFileSync(path.join(__dirname, "../Fixtures/anchor-page.txt"), "utf8");

function anchor(text, quote, start = text.indexOf(quote)) {
  const end = start + quote.length;
  return {exact: quote, start, end, prefix: text.slice(Math.max(0, start - 48), start),
    suffix: text.slice(end, end + 48)};
}

test("retains query and fragment while rejecting internal URLs and stripping credentials", () => {
  assert.equal(A.pageURL("HTTPS://Almanac.example:443/story?edition=2#/part"), "https://almanac.example/story?edition=2#/part");
  assert.equal(A.pageURL("http://user:pass@almanac.example/a"), "http://almanac.example/a");
  assert.equal(A.pageURL("about:blank"), null);
  assert.equal(A.pageURL("file:///notes"), null);
});

test("restores the original quote and reattaches the moved passage with context", () => {
  const saved = anchor(fixture, "emoji 🧭 and combining marks é.");
  assert.deepEqual(resolve(fixture, saved), {start: saved.start, end: saved.end});
  const moved = "Prologue: emoji 🧭 and combining marks é.\n" + fixture;
  assert.deepEqual(resolve(moved, saved), {
    start: moved.lastIndexOf(saved.exact), end: moved.lastIndexOf(saved.exact) + saved.exact.length
  });
});

test("does not guess across identical contexts, even when one is at the saved offset", () => {
  const saved = anchor(fixture, "selected passage");
  assert.equal(resolve(fixture + "\n" + fixture, saved), null);
  assert.equal(resolve(fixture.replace(saved.exact, ""), saved), null);
  assert.equal(resolve("This browser cannot find the phrase anymore.", saved), null);
});

test("a short moved quote requires adjacent context", () => {
  const old = "An introduction. The map belongs here.";
  const saved = anchor(old, "map");
  assert.equal(resolve("A different map is shown.", saved), null);
  const moved = "A new foreword. " + old;
  const start = moved.lastIndexOf("map");
  assert.deepEqual(resolve(moved, saved), {start, end: start + 3});
});

test("maps whitespace-only reflow back to UTF-16 offsets without guessing between identical copies", () => {
  const old = "The title and adjacent note: Research 🧭\n   journal answers this question.";
  const saved = anchor(old, "Research 🧭\n   journal");
  const current = "A new introduction. " + old.replace("\n   ", "\u00a0");
  assert.deepEqual(resolve(current, saved), {
    start: current.indexOf("Research"), end: current.indexOf(" answers")
  });
  assert.equal(resolve(current + " " + current, saved), null);
  assert.equal(resolve(current.replace("journal", "log"), saved), null);
});

test("DOM Range offsets round-trip across text nodes using UTF-16 code units", () => {
  const document = {createRange() {
    return {setStart(node, start) { this.start = [node.data, start]; },
      setEnd(node, end) { this.end = [node.data, end]; }};
  }};
  const parentElement = {closest: () => null};
  const first = {data: "a🧭", length: 3, ownerDocument: document, parentElement};
  const second = {data: "éb", length: 3, ownerDocument: document, parentElement};
  const index = {text: first.data + second.data, entries: [
    {node: first, start: 0, end: 3}, {node: second, start: 3, end: 6}
  ]};
  const saved = capture(index, {startContainer: first, startOffset: 1, endContainer: second,
    endOffset: 2, intersectsNode: () => true});
  assert.deepEqual(saved, {start: 1, end: 5, exact: "🧭é", prefix: "a", suffix: "b"});
  const actual = ranges(index, resolve(index.text, saved)).map(range => [range.start, range.end]);
  assert.deepEqual(actual, [[["a🧭", 1], ["a🧭", 3]], [["éb", 0], ["éb", 2]]]);
});

test("search checks URL, title, quote and note as literal strings", () => {
  const record = {url: "https://example.com/chapter", title: "L’Édition", anchor: {exact: "A passage"}, note: "<script>nothing</script>"};
  for (const query of ["chapter", "édition", "PASSAGE", "<script>"]) assert.equal(A.matches(record, query), true);
  assert.equal(A.matches(record, "absent"), false);
  record.tags = ["Cafe\u0301", "Reading"];
  assert.equal(A.matches(record, 'café "a passage" chapter'), true);
  assert.equal(A.matches(record, "reading missing"), false);
  assert.deepEqual(A.changes({tags: ["Cafe\u0301", "CAFÉ"], mark: "orange"}), {tags: ["Café"], mark: "orange"});
  assert.equal(A.changes({mark: "constructor"}), null);
  assert.equal(A.changes({tags: ["un\nbounded"]}), null);
  assert.match(A.exportText([record]), /Tags: .*Reading/);
});

test("all ten colors keep their IDs through storage, export, and the injected highlight styles", () => {
  const stylesheet = readFileSync(path.join(__dirname, base, "highlight.css"), "utf8");
  const paints = new Map(Array.from(stylesheet.matchAll(/::highlight\(([^)]+)\)\s*\{([^}]+)\}/g),
    ([, name, rule]) => [name, rule]));
  assert.equal(Object.keys(A.marks).length, 10);
  assert.equal(new Set(Object.values(A.markColors)).size, 10);
  assert.equal(paints.size, 30);
  for (const [id, hex] of Object.entries({aqua: "#9DD9D2", gold: "#F4D06F", orange: "#FF8811"})) {
    assert.equal(A.markColors[id], hex);
  }

  const url = "https://example.com/article";
  for (const [mark, name] of Object.entries(A.marks)) {
    const record = {id: randomUUID(), version: 1, url, title: "Article", anchor: anchor("Text", "Text"),
      note: "", createdAt: "", updatedAt: "", mark};
    assert.deepEqual(A.changes({mark}), {mark});
    assert.deepEqual(A.decodeBucket({version: 1, records: [record]}, url), [record]);
    assert.ok(A.exportText([record]).includes("Mark: " + name));
    const color = A.markColors[mark];
    assert.ok(paints.get(A.highlightName("highlight", mark)).includes(`background-color: ${color}`));
    assert.ok(paints.get(A.highlightName("underline", mark)).includes(`underline solid ${color}`));
    assert.ok(paints.get(A.highlightName("note", mark)).includes(`underline dotted ${color}`));
  }
});

test("Markdown renders only safe elements and treats active HTML and non-HTTP links as text", () => {
  const make = (tag = "fragment") => ({tag, children: [],
    append(...children) { this.children.push(...children); }});
  const document = {createElement: make, createDocumentFragment: () => make()};
  const markup = "# Heading\n\n**bold** and *emphasis*\n\n- one\n- two\n\n" +
    '<script>alert(1)</script> ![image](https://example.test/image) [open](https://example.test/) [bad](javascript:alert)';
  const tree = Markdown.render(document, markup);
  const nodes = root => [root, ...(root.children ?? []).filter(child => typeof child === "object").flatMap(nodes)];
  assert.deepEqual(nodes(tree).map(node => node.tag), ["fragment", "h3", "p", "strong", "em", "ul", "li", "li", "p", "a"]);
  const link = nodes(tree).find(node => node.tag === "a");
  assert.equal(link.href, "https://example.test/");
  assert.equal(link.rel, "noopener noreferrer");
  assert.match(JSON.stringify(tree), /<script>alert\(1\)<\/script>/);
});

test("sidebar messages preserve v1 records and keep Archive discovery in trusted contexts", async () => {
  const storage = {};
  const session = {};
  const url = "https://site.example/chapter?q=1#/scene";
  const sibling = "https://site.example/other";
  const literal = "<img src=x onerror=alert(1)>";
  const anchorData = anchor("before 🧭 after", "🧭");
  const token = "25".repeat(16);
  const workspaceURL = "safari-web-extension://test/workspace.html";
  const panelURL = "safari-web-extension://test/panel.html";
  const opened = [];
  const forwarded = [];
  let sourcePanel = "search";
  let fail = false;
  let calls;
  let waitForSource = false;
  let waitForDeletion = false;
  let finishSource;
  const finishDeletions = [];

  function launch() {
    const browser = {
      runtime: {id: "extension", getURL: path => "safari-web-extension://test/" + path,
        onMessage: {addListener: message => {calls = {...calls, message};}},
        onConnect: {addListener: connect => {calls = {...calls, connect};}}},
      action: {onClicked: {addListener: action => {calls = {...calls, action};}}},
      tabs: {
        async sendMessage(id, message) {
          forwarded.push(message);
          if (id !== 1) throw Error("No content script");
          if (message.type === "ui.context" && (!message.token || message.token === token)) {
            if (waitForSource) return new Promise(resolve => { finishSource = resolve; });
            return {url, panel: sourcePanel, resolved: {}};
          }
          if (message.type === "ui.deleted" && waitForDeletion) {
            return new Promise(resolve => { finishDeletions.push(resolve); });
          }
          if (message.type === "ui.page") return {url, title: literal, count: 12, minutes: 1};
          if (message.type === "ui.selection") return {url, title: literal, anchor: anchorData};
          if (message.type === "ui.toggle") return {available: true};
        },
        async create(options) { opened.push(options.url); }
      },
      storage: {
        local: {
          async get(key) {
            if (!key) return structuredClone(storage);
            return Object.fromEntries([key].flat().filter(name => Object.hasOwn(storage, name))
              .map(name => [name, structuredClone(storage[name])]));
          },
          async set(update) {
            if (fail) throw new Error("Quota");
            Object.assign(storage, structuredClone(update));
          }
        },
        session: {
          async get(key) { return key ? Object.hasOwn(session, key) ? {[key]: session[key]} : {} : {...session}; },
          async set(update) { Object.assign(session, update); },
          async remove(keys) { for (const key of [keys].flat()) delete session[key]; }
        }
      }
    };
    const context = vm.createContext({browser, URL, crypto: {randomUUID}, setTimeout, clearTimeout});
    for (const file of ["annotations.js", "page-tools.js", "background.js"]) {
      vm.runInContext(readFileSync(path.join(__dirname, base, file), "utf8"), context);
    }
    return calls;
  }

  const page = {id: "extension", url, tab: {id: 1}, frameId: 0};
  const workspace = {id: "extension", url: workspaceURL + "#settings/1", frameId: 0};
  const frame = {id: "extension", url: panelURL + "#search/" + token + "/1", tab: {id: 1}, frameId: 2};
  const source = 1;
  let {message: dispatch, action} = launch();
  assert.ok((await dispatch({type: "ui.data", source}, page)).error);
  assert.ok((await dispatch({type: "ui.data", source, token: "11".repeat(16)}, frame)).error);
  assert.ok((await dispatch({type: "ui.data", source, token}, {...frame, frameId: 0})).error);
  assert.ok((await dispatch({type: "page.load", url}, {...page, frameId: 2})).error);
  assert.ok((await dispatch({type: "page.load", url: "https://different.example/"}, page)).error);

  await action({id: 1});
  await action({id: 2});
  assert.deepEqual(opened, [workspaceURL + "#settings/2"]);

  await dispatch({type: "ui.site", source, enabled: true}, workspace);
  assert.ok((await dispatch({type: "ui.hand", source, hand: "right"}, page)).error);
  assert.ok((await dispatch({type: "ui.hand", source, token, hand: "right"}, frame)).error);
  assert.ok((await dispatch({type: "ui.hand", source, hand: "diagonal"}, workspace)).error);
  assert.equal((await dispatch({type: "ui.hand", source, hand: "right"}, workspace)).error, undefined);
  assert.equal((await dispatch({type: "ui.data", source, panel: "settings"}, workspace)).hand, "right");
  assert.ok((await dispatch({type: "ui.capture", source}, page)).error);
  assert.ok((await dispatch({type: "ui.capture", source, token}, frame)).error);
  const capture = await dispatch({type: "ui.capture", source}, workspace);
  assert.equal(capture.selection.anchor.exact, anchorData.exact);
  assert.ok((await dispatch({type: "ui.create", source, draftID: randomUUID(),
    patch: {style: "underline"}, selection: {...capture.selection, url: sibling}}, workspace)).error);
  const {record} = await dispatch({type: "ui.create", source, note: "Browser note"}, workspace);
  assert.ok(A.validID(record.id));
  assert.equal(record.title, literal);
  assert.equal(forwarded.some(message => Object.hasOwn(message, "note")), false);

  ({message: dispatch} = launch());
  const restored = (await dispatch({type: "page.load", url}, page)).records[0];
  assert.equal(restored.id, record.id);
  assert.equal(restored.note, undefined);
  assert.equal((await dispatch({type: "page.load", url: sibling}, page)).records.length, 0);

  const edit = {type: "ui.note", source, url, id: record.id, note: literal};
  fail = true;
  assert.ok((await dispatch(edit, workspace)).error);
  assert.equal((await dispatch({type: "ui.data", source}, workspace)).records[0].note, "Browser note");
  fail = false;
  await dispatch(edit, workspace);
  assert.equal((await dispatch({type: "ui.data", source, token}, frame)).records[0].note, literal);
  const update = {type: "ui.bulk", source, entries: [{url, id: record.id}],
    patch: {mark: "gold", style: "underline", tags: ["Private research"]}};
  assert.ok((await dispatch(update, page)).error);
  assert.equal((await dispatch(update, workspace)).changed.length, 1);
  const projected = (await dispatch({type: "page.load", url}, page)).records[0];
  assert.equal(projected.mark, "gold");
  assert.equal(projected.style, "underline");
  assert.equal(projected.tags, undefined);
  assert.equal(projected.note, undefined);
  assert.ok((await dispatch({type: "ui.reattach", source, url: sibling, id: record.id}, workspace)).error);
  assert.equal((await dispatch({type: "ui.reattach", source, url, id: record.id}, workspace)).error, undefined);

  const customName = "Reading Room";
  const readSettings = {type: "ui.data", source, panel: "settings"};
  const checkName = {type: "ui.checkArchiveName", source, token, name: customName};
  const appearance = {type: "ui.appearance", source, token, theme: "pixel", sound: true};
  assert.ok((await dispatch(appearance, page)).error);
  assert.ok((await dispatch({...appearance, panel: "settings"}, frame)).error);
  sourcePanel = "settings";
  assert.ok((await dispatch({...appearance, sound: "true"}, frame)).error);
  assert.ok((await dispatch({...appearance, theme: "unknown"}, frame)).error);
  assert.equal(storage["appearance:v1"], undefined);
  assert.equal((await dispatch(appearance, frame)).error, undefined);
  assert.deepEqual(storage["appearance:v1"], {theme: "pixel", sound: true});
  sourcePanel = "search";
  assert.equal((await dispatch({...readSettings, token}, frame)).appearance, undefined);
  assert.deepEqual((await dispatch(readSettings, workspace)).appearance, {theme: "pixel", sound: true});
  assert.equal((await dispatch(readSettings, workspace)).archiveConfigured, false);
  assert.ok((await dispatch(checkName, page)).error);
  assert.ok((await dispatch({type: "ui.rename", source, token, name: customName}, frame)).error);
  assert.equal((await dispatch({type: "ui.rename", source, name: customName}, workspace)).saved, true);
  assert.equal((await dispatch({type: "ui.rename", source, name: "Another Room"}, workspace)).saved, false);
  const setup = await dispatch(readSettings, workspace);
  assert.equal(setup.archiveConfigured, true);
  assert.equal(JSON.stringify(setup).includes(customName), false);
  assert.equal((await dispatch(checkName, frame)).matches, true);
  assert.equal((await dispatch({...checkName, name: customName.toLowerCase()}, frame)).matches, false);
  assert.equal(JSON.stringify(await dispatch({type: "ui.data", source, token, panel: "search"}, frame)).includes(customName), false);
  assert.equal((await dispatch({type: "page.load", url}, page)).name, undefined);
  const open = {type: "ui.openArchive", source, token};
  assert.ok((await dispatch(open, frame)).error);
  assert.ok((await dispatch({...open, name: customName.toLowerCase()}, frame)).error);
  assert.ok((await dispatch({...open, name: customName}, page)).error);
  assert.equal(opened.length, 1);
  assert.equal((await dispatch({...open, name: customName}, workspace)).opened, false);
  assert.equal((await dispatch({...open, name: customName}, frame)).opened, true);
  assert.match(opened.at(-1), /workspace\.html#open\/[0-9a-f]{32}$/);
  const receipt = opened.at(-1).split("/").at(-1);
  const consume = {type: "ui.consumeArchive", launch: receipt};
  assert.ok((await dispatch(consume, frame)).error);
  assert.ok((await dispatch(consume, {...workspace, frameId: 2})).error);
  assert.ok((await dispatch({...consume, launch: "12".repeat(16)}, workspace)).error);
  ({message: dispatch} = launch());
  assert.equal((await dispatch(consume, {...workspace, url: opened.at(-1)})).error, undefined);
  assert.ok((await dispatch(consume, workspace)).error);
  assert.equal(Object.keys(session).length, 0);
  assert.ok(opened.every(url => !url.includes(customName)));
  assert.equal(forwarded.some(message => JSON.stringify(message).includes(customName)), false);

  const savedRecords = (await dispatch({type: "ui.data", source}, workspace)).records;
  assert.equal(savedRecords.length, 1);
  const deletion = {type: "ui.delete", source, url, id: record.id};
  fail = true;
  assert.ok((await dispatch(deletion, workspace)).error);
  assert.equal((await dispatch({type: "page.load", url}, page)).records.length, 1);
  assert.equal(forwarded.some(message => message.type === "ui.deleted"), false);
  fail = false;

  // A Safari tab can suspend either the initial page lookup or the highlight update.
  // Neither response is necessary to delete a stored annotation from the workspace.
  waitForSource = true;
  waitForDeletion = true;
  const reading = dispatch({type: "ui.data", source}, workspace);
  await new Promise(setImmediate);
  assert.equal(typeof finishSource, "function");
  let timer;
  try {
    const response = await Promise.race([dispatch(deletion, workspace), new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("Deletion waited on the source tab.")), 300);
    })]);
    assert.equal(response.error, undefined);
    assert.equal((await dispatch(deletion, workspace)).error, undefined);
    assert.ok(forwarded.some(message => message.type === "ui.deleted" && message.id === record.id && message.url === url));
    assert.equal((await dispatch({type: "page.load", url}, page)).records.length, 0);
  } finally {
    clearTimeout(timer);
    waitForDeletion = false;
    waitForSource = false;
    finishSource({url, panel: "search", resolved: {}});
    finishDeletions.forEach(resolve => resolve());
  }
  assert.equal((await reading).records.length, 0);
  assert.equal((await dispatch({type: "ui.data", source}, workspace)).records.length, 0);
  assert.equal((await dispatch({type: "page.load", url}, page)).records.length, 0);
  ({message: dispatch} = launch());
  assert.equal((await dispatch({type: "page.load", url}, page)).records.length, 0);
  assert.equal((await dispatch({type: "ui.data", source}, workspace)).records.length, 0);

  const otherRecord = {...record, url: sibling, id: randomUUID()};
  storage[A.pagePrefix + url] = {version: A.version, records: [record]};
  storage[A.pagePrefix + sibling] = {version: A.version, records: [otherRecord]};
  const batch = {type: "ui.bulk", source, remove: true, entries: [record, otherRecord]};
  fail = true;
  assert.ok((await dispatch(batch, workspace)).error);
  assert.equal((await dispatch({type: "ui.data", source}, workspace)).records.length, 2);
  fail = false;
  assert.equal((await dispatch(batch, workspace)).changed.length, 2);
  ({message: dispatch} = launch());
  assert.equal((await dispatch({type: "ui.data", source}, workspace)).records.length, 0);

  assert.ok((await dispatch({type: "ui.bookmarks", source}, page)).error);
  assert.ok((await dispatch({type: "ui.page", source, token, panel: "info"}, frame)).error);
  assert.equal((await dispatch({type: "ui.page", source, panel: "info"}, workspace)).count, 12);
  const add = {type: "ui.bookmarkSave", source, folder: "Notes", title: "Annotated page"};
  const {items: [bookmark]} = await dispatch(add, workspace);
  assert.equal(bookmark.url, url);
  assert.ok((await dispatch(add, workspace)).error);
  await dispatch({type: "ui.bookmarkEdit", source, id: bookmark.id, folder: "Read later", title: "Saved excerpt"}, workspace);
  ({message: dispatch} = launch());
  const {items: [updated]} = await dispatch({type: "ui.bookmarks", source}, workspace);
  assert.equal(updated.folder, "Read later");
  assert.equal(updated.title, "Saved excerpt");
  await dispatch({type: "ui.bookmarkOpen", source, id: bookmark.id}, workspace);
  assert.equal(opened.at(-1), url);
  await dispatch({type: "ui.bookmarkDelete", source, id: bookmark.id}, workspace);
  assert.equal((await dispatch({type: "ui.bookmarks", source}, workspace)).items.length, 0);
  function settingsPort(sender) {
    let request;
    let disconnected;
    let closed = false;
    const replies = [];
    return {
      name: "archive-settings", sender, replies,
      onMessage: {addListener(handler) { request = handler; }},
      onDisconnect: {addListener(handler) { disconnected = handler; }},
      postMessage(response) { replies.push(response); },
      disconnect() { closed = true; disconnected?.(); },
      submit(name) { request?.({name}); },
      get closed() { return closed; }
    };
  }
  for (const untrusted of [page, frame, {...workspace, frameId: 2}]) {
    const port = settingsPort(untrusted);
    calls.connect(port);
    assert.equal(port.closed, true);
  }
  const canceled = settingsPort(workspace);
  calls.connect(canceled);
  canceled.submit("Canceled name");
  canceled.disconnect();
  const settings = settingsPort(workspace);
  calls.connect(settings);
  settings.submit("New reading room");
  settings.submit("Unexpected second request");
  await new Promise(setImmediate);
  assert.equal(canceled.replies.length, 0);
  assert.equal(settings.replies.length, 1);
  assert.equal(settings.replies[0].saved, true);
  assert.equal((await dispatch({...checkName, name: "New reading room"}, frame)).matches, true);
  assert.equal((await dispatch(checkName, frame)).matches, false);
  assert.equal((await dispatch({...checkName, name: "Canceled name"}, frame)).matches, false);
  assert.equal(JSON.stringify(await dispatch(readSettings, workspace)).includes("New reading room"), false);

  const draft = {type: "ui.create", source, draftID: randomUUID(),
    patch: {style: "note", note: "Draft after reopening"}, selection: capture.selection};
  assert.equal((await dispatch(draft, workspace)).record.id, draft.draftID);
  assert.equal((await dispatch(draft, workspace)).record.id, draft.draftID);
  const {records: afterDraft} = await dispatch({type: "page.load", url}, page);
  assert.equal(afterDraft.length, 1);
  assert.equal(afterDraft[0].style, "note");

});


test("Markdown export groups sources, follows page order, and keeps captured markup literal", () => {
  const url = "https://example.com/article?edition=2#part";
  const record = (overrides) => ({url, title: "Chapter [one]", anchor: {exact: "First", start: 0},
    note: "", mark: "gold", style: "highlight", tags: ["reading"], updatedAt: "2026-12-27", ...overrides});
  const records = [
    record({anchor: {exact: "Later\n# heading", start: 40}, note: "**My note**\nSecond line"}),
    record({url: "https://example.org", title: "", anchor: {exact: "Other", start: 1}}),
    record({anchor: {exact: "First <img> & text", start: 2}})
  ];
  const original = JSON.stringify(records);
  const result = A.exportMarkdown(records);
  assert.equal(JSON.stringify(records), original);
  assert.equal(result.match(/^## /gm).length, 2);
  assert.ok(result.includes("## Chapter \\[one\\]"));
  assert.ok(result.includes("Source: <" + url + ">"));
  assert.ok(result.includes("> First \\<img\\> \\& text"));
  assert.ok(result.includes("> Later\n> \\# heading"));
  assert.ok(result.includes("**Note**\n\n> **My note**\n> Second line"));
  assert.ok(result.indexOf("> First") < result.indexOf("> Later"));
  assert.ok(result.indexOf("> Later") < result.indexOf("> Other"));
  assert.ok(result.includes("Tags: reading"));
  assert.ok(result.includes("Highlight · Gold"));
  assert.equal(A.exportMarkdown([]), "# Thalamark annotations\n\nNo annotations.\n");
});
