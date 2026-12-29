"use strict";

(() => {
  const A = AnnotationData;
  const panelURL = browser.runtime.getURL("panel.html");
  const workspaceURL = browser.runtime.getURL("workspace.html");
  const nameKey = "archive-discovery:v1";
  const appearanceKey = "appearance:v1";
  const defaultName = "Private Archive";
  const launchPrefix = "archive-launch:v1:";
  const P = PageTools;
  const panels = new Set(Object.keys(P.panels));
  const pageRequests = new Set(["ui.data", "ui.site", "ui.capture", "ui.create", "ui.reattach", "ui.page", "ui.bookmarks", "ui.bookmarkSave"]);
  const mutations = new Set(["ui.site", "ui.hand", "ui.appearance", "ui.create", "ui.note", "ui.reattach", "ui.delete", "ui.bulk", "ui.bookmarkSave",
    "ui.bookmarkEdit", "ui.bookmarkDelete", "ui.rename", "ui.openArchive", "ui.consumeArchive"]);
  let pending = Promise.resolve();

  function pageKey(url) { return A.pagePrefix + url; }
  function siteKey(url) { return A.sitePrefix + A.origin(url); }
  function tabID(value) { return Number.isSafeInteger(value) && value >= 0 ? value : null; }
  function error(message) { return {error: message}; }
  function validToken(token) { return typeof token === "string" && /^[0-9a-f]{32}$/.test(token); }
  function validName(name) { return typeof name === "string" && name === name.trim() && name.length > 0 && name.length <= 120; }

  async function enabled(url) {
    const key = siteKey(url);
    return (await browser.storage.local.get(key))[key] === true;
  }

  async function recordsFor(url) {
    const key = pageKey(url);
    const items = await browser.storage.local.get(key);
    return Object.hasOwn(items, key) ? A.decodeBucket(items[key], url) : [];
  }

  async function save(url, records) {
    await browser.storage.local.set({[pageKey(url)]: {version: A.version, records}});
  }

  async function currentSelection(ui, token) {
    const url = ui.site?.url;
    if (!url || !await enabled(url)) throw new Error("Enable annotations for this site in Settings.");
    const selection = await sendTab(ui.source, {type: "ui.selection", token});
    if (!selection || selection.url !== url || !A.validAnchor(selection.anchor) || typeof selection.title !== "string") {
      throw new Error("Select page text before opening Annotations.");
    }
    return selection;
  }

  async function bulk(message, ui) {
    if (!Array.isArray(message.entries) || !message.entries.length || message.entries.length > A.bulkLimit) return;
    const patch = message.remove === true ? null : A.changes(message.patch);
    if (message.remove !== true && (!patch || !Object.keys(patch).length)) return error("Choose fields to update.");
    const pages = new Map();
    for (const entry of message.entries) {
      const url = A.pageURL(entry?.url);
      if (!url || !A.validID(entry.id)) return;
      if (!pages.has(url)) pages.set(url, new Set());
      pages.get(url).add(entry.id);
    }
    const previous = await browser.storage.local.get([...pages.keys()].map(pageKey));
    const write = {};
    const changed = [];
    const updatedAt = new Date().toISOString();
    for (const [url, ids] of pages) {
      const key = pageKey(url);
      if (!Object.hasOwn(previous, key)) continue;
      const records = [];
      for (const record of A.decodeBucket(previous[key], url)) {
        if (!ids.has(record.id)) records.push(record);
        else {
          changed.push({url, id: record.id});
          if (patch) records.push({...record, ...patch, updatedAt});
        }
      }
      write[key] = {version: A.version, records};
    }
    if (changed.length) await browser.storage.local.set(write);
    if (!patch && ui.source !== null) {
      for (const [url, ids] of pages) sendTab(ui.source, {type: "ui.deleted", url, ids: [...ids]}).catch(() => {});
    }
    return {changed};
  }

  function sendTab(id, message) {
    let timer;
    const reply = Promise.resolve().then(() => browser.tabs.sendMessage(id, message, {frameId: 0}));
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("The source tab did not respond.")), 1800);
    });
    return Promise.race([reply, timeout]).finally(() => clearTimeout(timer));
  }

  async function siteContext(id, token) {
    if (id === null) return null;
    try {
      const info = await sendTab(id, {type: "ui.context", token});
      const url = A.pageURL(info?.url);
      const title = typeof info?.title === "string" ? info.title.slice(0, P.titleLimit) : "";
      return url && (!token || panels.has(info.panel)) ? {...info, url, title: title || new URL(url).hostname} : null;
    } catch {
      return null;
    }
  }

  function openWorkspace(route, source = null) {
    const suffix = source === null ? "" : "/" + source;
    return browser.tabs.create({url: workspaceURL + "#" + route + suffix});
  }

  function archiveName(stored) {
    return validName(stored[nameKey]) ? stored[nameKey] : defaultName;
  }

  async function openArchiveTab() {
    const launch = crypto.randomUUID().replaceAll("-", "");
    const key = launchPrefix + launch;
    const now = Date.now();
    const issued = await browser.storage.session.get(null);
    const expired = Object.keys(issued).filter(id => id.startsWith(launchPrefix) && issued[id] <= now);
    if (expired.length) await browser.storage.session.remove(expired);
    await browser.storage.session.set({[key]: now + 60_000});
    try {
      await openWorkspace("open", launch);
    } catch (error) {
      await browser.storage.session.remove(key);
      throw error;
    }
  }

  async function handlePage(message, sender) {
    const url = A.pageURL(message.url);
    if (!url || A.origin(sender.url) !== A.origin(url)) return;
    const id = tabID(sender.tab.id);
    if (message.type === "page.tab" && id !== null) return {id};
    if (message.type === "page.openUI" && panels.has(message.panel) && id !== null) {
      await openWorkspace(message.panel, id);
      return {};
    }
    if (message.type !== "page.load") return;
    const isEnabled = await enabled(url);
    const records = isEnabled ? await recordsFor(url) : [];
    return {enabled: isEnabled, records: A.anchors(records)};
  }

  async function resolveUI(message, sender, path) {
    if (path === workspaceURL && (sender.frameId === 0 || sender.frameId === undefined)) {
      const source = tabID(message.source);
      return {top: true, source, site: pageRequests.has(message.type) ? await siteContext(source) : null};
    }
    if (path !== panelURL || sender.frameId === 0 || !validToken(message.token)) return null;
    // A frame's tab ID may be omitted. The active content script still verifies
    // the random panel token against the tab identified by the routing hint.
    const source = tabID(sender.tab?.id) ?? tabID(message.source);
    const site = await siteContext(source, message.token);
    return site ? {top: false, source, site} : null;
  }

  async function bookmarks(message, ui) {
    if (!ui.top && ui.site.panel !== "bookmarks") return;
    const key = P.bookmarkKey;
    const items = P.bookmarkList((await browser.storage.local.get(key))[key]);
    if (message.type === "ui.bookmarks") {
      return {items, current: ui.site?.url ? {url: ui.site.url, title: ui.site.title} : null};
    }
    if (message.type === "ui.bookmarkSave") {
      const url = ui.site?.url;
      const fields = P.bookmarkFields(message);
      if (!url || !fields) return error("Open an HTTP or HTTPS page to save a bookmark.");
      if (items.some(item => item.url === url)) return error("This page is already bookmarked.");
      items.unshift({id: crypto.randomUUID(), url, title: fields.title || ui.site.title, folder: fields.folder,
        createdAt: new Date().toISOString()});
    } else {
      if (!A.validID(message.id)) return;
      const index = items.findIndex(item => item.id === message.id);
      if (index < 0) return error("This bookmark no longer exists.");
      if (message.type === "ui.bookmarkOpen") {
        await browser.tabs.create({url: A.pageURL(items[index].url)});
        return {};
      }
      if (message.type === "ui.bookmarkDelete") items.splice(index, 1);
      else {
        const fields = P.bookmarkFields(message);
        if (!fields?.title) return error("Enter a bookmark title.");
        items[index] = {...items[index], ...fields};
      }
    }
    await browser.storage.local.set({[key]: {version: 1, items}});
    return {items};
  }

  async function handleUI(message, ui) {
    const url = ui.site?.url;
    if (!ui.top && ["ui.note", "ui.delete", "ui.bulk"].includes(message.type) &&
        !["notebook", "search"].includes(ui.site.panel)) return;
    if (!ui.top && ["ui.capture", "ui.create"].includes(message.type) && !Object.hasOwn(A.composerStyles, ui.site.panel)) return;
    if (!ui.top && message.type === "ui.reattach" && ui.site.panel !== "notebook") return;
    switch (message.type) {
      case "ui.data": {
        const settings = (ui.top ? message.panel : ui.site.panel) === "settings";
        const stored = await browser.storage.local.get(settings ? [nameKey, A.handKey, appearanceKey, ...(url ? [siteKey(url)] : [])] : null);
        const records = Object.entries(stored)
          .filter(([key]) => key.startsWith(A.pagePrefix))
          .flatMap(([key, bucket]) => A.decodeBucket(bucket, key.slice(A.pagePrefix.length)));
        return {
          enabled: url ? stored[siteKey(url)] === true : false,
          url, resolved: ui.site?.resolved ?? {},
          archiveConfigured: settings ? validName(stored[nameKey]) : undefined,
          hand: settings && A.validHand(stored[A.handKey]) ? stored[A.handKey] : "left",
          appearance: settings ? stored[appearanceKey] : undefined,
          records: records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
          drafts: Object.fromEntries(records.filter(({id}) => Object.hasOwn(stored, A.draftKey(id, true)))
            .map(({id}) => [id, stored[A.draftKey(id, true)]]))
        };
      }
      case "ui.appearance": {
        if ((!ui.top && ui.site.panel !== "settings") || !["solstice", "pixel"].includes(message.theme) ||
            typeof message.sound !== "boolean") return;
        await browser.storage.local.set({[appearanceKey]: {theme: message.theme, sound: message.sound}});
        return {};
      }
      case "ui.hand":
        if ((!ui.top && ui.site.panel !== "settings") || !A.validHand(message.hand)) return;
        await browser.storage.local.set({[A.handKey]: message.hand});
        return {};
      case "ui.site":
        if (!url || typeof message.enabled !== "boolean") return;
        await browser.storage.local.set({[siteKey(url)]: message.enabled});
        return {};
      case "ui.capture": {
        if (!url || !await enabled(url)) return {url, enabled: false, selection: null};
        try {
          const selection = await currentSelection(ui, message.token);
          return {url, enabled: true, selection: {...selection, title: selection.title.slice(0, 512)}};
        } catch {
          return {url, enabled: true, selection: null};
        }
      }
      case "ui.create": {
        const patch = A.changes(message.patch ?? {note: message.note});
        if (!patch) return error("Check the note, tags, color, and style.");
        if (!url || !await enabled(url)) return error("Enable annotations for this site in Settings.");
        if (message.draftID !== undefined && !A.validID(message.draftID)) return;
        const records = await recordsFor(url);
        const existing = records.find(record => record.id === message.draftID);
        if (existing) return {record: existing};
        let selection;
        try {
          selection = message.selection ?? await currentSelection(ui, message.token);
          if (message.selection && !A.validCapture(selection, url)) return error("This draft belongs to a different page.");
        }
        catch (problem) { return error(problem.message); }
        const now = new Date().toISOString();
        const record = {
          version: A.version, id: message.draftID ?? crypto.randomUUID(), url, title: selection.title.slice(0, 512),
          anchor: selection.anchor, note: "", ...patch, createdAt: now, updatedAt: now
        };
        await save(url, [...records, record]);
        sendTab(ui.source, {type: "ui.saved", token: message.token}).catch(() => {});
        return {record};
      }
      case "ui.note":
      case "ui.reattach": {
        const target = A.pageURL(message.url);
        if (!target || !A.validID(message.id)) return;
        let patch;
        if (message.type === "ui.reattach") {
          if (target !== url) return error("Select text on the annotation’s original page.");
          try {
            const selection = await currentSelection(ui, message.token);
            patch = {anchor: selection.anchor};
          } catch (problem) { return error(problem.message); }
        } else {
          patch = A.changes(message.patch ?? {note: message.note});
          if (!patch) return error("Check the note, tags, and mark.");
        }
        const records = await recordsFor(target);
        const index = records.findIndex(record => record.id === message.id);
        if (index < 0) return error("This annotation no longer exists.");
        records[index] = {...records[index], ...patch, updatedAt: new Date().toISOString()};
        await save(target, records);
        if (message.type === "ui.reattach") sendTab(ui.source, {type: "ui.saved", token: message.token}).catch(() => {});
        return {};
      }
      case "ui.bulk":
        return bulk(message, ui);
      case "ui.delete": {
        const target = A.pageURL(message.url);
        if (!target || !A.validID(message.id)) return;
        const records = await recordsFor(target);
        const remaining = records.filter(record => record.id !== message.id);
        if (remaining.length !== records.length) await save(target, remaining);
        // A committed delete and an already-deleted record have the same result.
        // Storage events update open pages; the source tab gets a best-effort notification.
        if (ui.source !== null) sendTab(ui.source, {type: "ui.deleted", url: target, id: message.id}).catch(() => {});
        return {};
      }
      case "ui.bookmarks":
      case "ui.bookmarkSave":
      case "ui.bookmarkEdit":
      case "ui.bookmarkOpen":
      case "ui.bookmarkDelete":
        return bookmarks(message, ui);
      case "ui.page": {
        const panel = message.panel;
        if (!P.pagePanels.has(panel) || (!ui.top && ui.site.panel !== panel)) return;
        if (!url) return error("Open an HTTP or HTTPS page and grant Thalamark website access.");
        const page = await sendTab(ui.source, {type: "ui.page", panel, token: message.token});
        return page?.url === url ? page : error("The source page changed. Open this tool again.");
      }
      case "ui.openTool":
        if (ui.top || ui.site.panel !== message.panel || !P.pagePanels.has(message.panel)) return;
        await openWorkspace(message.panel, ui.source);
        return {};
      case "ui.openExtra":
        if ((!ui.top && ui.site.panel !== "settings") || !Object.hasOwn(P.extra, message.panel)) return;
        await openWorkspace(message.panel, ui.source);
        return {};
      case "ui.closeDrawer":
        if (ui.top) return;
        await sendTab(ui.source, {type: "ui.closeDrawer", token: message.token}).catch(() => {});
        return {};
      case "ui.rename": {
        if (!ui.top || !validName(message.name)) return error("Use an Archive name of 1–120 characters.");
        const stored = await browser.storage.local.get(nameKey);
        if (validName(stored[nameKey])) return {saved: false};
        await browser.storage.local.set({[nameKey]: message.name});
        return {saved: true};
      }
      case "ui.checkArchiveName":
      case "ui.openArchive": {
        if (!ui.top && ui.site.panel !== "search") return;
        const stored = await browser.storage.local.get(nameKey);
        const matches = message.name === archiveName(stored);
        if (message.type === "ui.checkArchiveName") return {matches};
        if (!matches) return error("Enter the exact Archive name in Search.");
        if (!ui.top) await openArchiveTab();
        return {opened: !ui.top};
      }
      case "ui.consumeArchive": {
        if (!ui.top || !validToken(message.launch)) return;
        const key = launchPrefix + message.launch;
        const grants = await browser.storage.session.get(key);
        if (!Object.hasOwn(grants, key)) return;
        await browser.storage.session.remove(key);
        if (grants[key] > Date.now()) return {};
        return;
      }
      case "ui.openSettings": {
        if (ui.top || ui.site.panel !== "settings") return;
        const stored = await browser.storage.local.get(nameKey);
        if (validName(stored[nameKey])) return {};
        await openWorkspace("settings", ui.source);
        return {};
      }
    }
  }

  async function handle(message, sender) {
    if (!message || typeof message !== "object" || sender.id !== browser.runtime.id ||
        typeof sender.url !== "string" || typeof message.type !== "string") return;
    if (message.type.startsWith("page.") && sender.tab && sender.frameId === 0) {
      return handlePage(message, sender);
    }
    if (!message.type.startsWith("ui.")) return;
    const ui = await resolveUI(message, sender, sender.url.split(/[?#]/, 1)[0]);
    if (!ui) return;
    if (!mutations.has(message.type)) return handleUI(message, ui);
    // Serialize commits, while source-tab checks and ordinary reads proceed independently.
    return enqueue(() => handleUI(message, ui));
  }

  function enqueue(action) {
    const response = pending.then(action);
    pending = response.catch(() => {});
    return response;
  }

  browser.runtime.onConnect.addListener(port => {
    if (port.name !== "archive-settings") return;
    const sender = port.sender;
    const path = sender?.url?.split(/[?#]/, 1)[0];
    if (sender?.id !== browser.runtime.id || path !== workspaceURL ||
        (sender.frameId !== undefined && sender.frameId !== 0)) {
      port.disconnect();
      return;
    }
    let connected = true;
    let submitted = false;
    port.onDisconnect.addListener(() => { connected = false; });
    port.onMessage.addListener(message => {
      if (submitted || !connected) return;
      submitted = true;
      enqueue(async () => {
        if (!connected) return;
        if (!validName(message?.name)) return error("Use an Archive name of 1–120 characters.");
        await browser.storage.local.set({[nameKey]: message.name});
        return {saved: true};
      }).then(reply => {
        if (connected && reply) port.postMessage(reply);
      }, () => {
        if (connected) port.postMessage(error("The new name could not be saved."));
      }).catch(() => {});
    });
  });

  browser.runtime.onMessage.addListener((message, sender) => {
    return handle(message, sender).then(result => result ?? error("This Thalamark control is unavailable."),
      () => error("Thalamark could not complete this action. Check website access or storage and try again."));
  });

  browser.action.onClicked.addListener(async tab => {
    const id = tabID(tab?.id);
    if (id !== null) {
      try {
        if ((await sendTab(id, {type: "ui.toggle"}))?.available) return;
      } catch {
        // Pages without Safari's site permission have no content-script receiver.
      }
    }
    await openWorkspace("settings", id);
  });
})();
