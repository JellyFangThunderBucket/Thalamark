"use strict";

(() => {
  if (window !== window.top || !document.body) return;
  const A = AnnotationData;
  const highlightName = "thalamark-annotations";
  const markPaint = {aqua: Solstice.tokens.active, gold: Solstice.tokens.primary, orange: Solstice.tokens.important};
  const highlightFor = (style, mark) => {
    if (style === "highlight") return mark === "aqua" ? highlightName : highlightName + "-" + mark;
    return highlightName + "-" + style + "-" + mark;
  };
  const supportsHighlight = typeof Highlight === "function" && !!globalThis.CSS?.highlights;
  let url = A.pageURL(location.href);
  let revision = 0;
  let enabled = false;
  let records = [];
  let resolved = {};
  let fallbackRanges = [];
  let geometryFrame;
  let selection = null;
  let observedRange;
  let textIndex;
  let refreshTimer;
  let renderTimer;
  let drawerTimer;
  let current;
  let activity;
  let fitBar;
  let drawer;
  let tabID;

  const host = document.createElement("div");
  host.setAttribute("data-thalamark-ui", "");
  Object.assign(host.style, {all: "initial", position: "fixed", zIndex: "2147483647",
    top: "var(--thalamark-viewport-top, 0px)",
    left: "var(--thalamark-viewport-left, 0px)",
    paddingLeft: "env(safe-area-inset-left, 0px)", paddingRight: "env(safe-area-inset-right, 0px)",
    boxSizing: "border-box", height: "var(--thalamark-viewport-height, 100dvh)",
    width: "var(--thalamark-viewport-width, 100vw)", pointerEvents: "none"});
  host.style.setProperty("pointer-events", "none", "important");
  // Closed shadow isolates styling. The extension-origin frame isolates input and data.
  const shadow = host.attachShadow({mode: "closed"});
  const overlays = document.createElement("div");
  shadow.append(overlays);

  function mount() {
    if (!host.isConnected) document.documentElement.append(host);
  }

  function showBar() {
    if (!activity) {
      Activity.styles(shadow);
      drawer = document.createElement("section");
      drawer.id = "thalamark-drawer";
      activity = Activity.create(drawer, {onSelect: selectPanel, onCollapse: closeDrawer, beforeAction: () => {
        rememberSelection();
        scheduleGeometry();
      }});
    }
    shadow.append(activity.shell);
    mount();
    if (fitBar) fitBar();
    else fitBar = Activity.fit(host, activity.resize);
    scheduleGeometry();
  }

  function dismiss() {
    if (!activity) return;
    closeDrawer();
    activity.expand(false, true);
    activity.shell.remove();
    if (!overlays.childElementCount) host.remove();
  }

  function closeDrawer() {
    clearTimeout(drawerTimer);
    current = undefined;
    drawer.replaceChildren();
    drawer.style.removeProperty("--thalamark-drawer-content-height");
    activity.show(null);
  }

  function fallback(panel) {
    const wrapper = document.createElement("p");
    wrapper.className = "thalamark-fallback";
    wrapper.textContent = "This page could not display the drawer. ";
    const open = document.createElement("button");
    open.type = "button";
    open.textContent = "Open " + Activity.panels[panel] + " in Safari";
    open.addEventListener("click", async event => {
      if (!event.isTrusted) return;
      try {
        await send({type: "page.openUI", url: A.pageURL(location.href), panel});
      } catch {
        wrapper.firstChild.textContent = "Open Thalamark from Safari’s extension menu. ";
      }
    });
    wrapper.append(open);
    drawer.replaceChildren(wrapper);
  }

  async function selectPanel(panel) {
    if (current?.panel === panel) {
      closeDrawer();
      return;
    }
    rememberSelection();
    closeDrawer();
    const token = Array.from(crypto.getRandomValues(new Uint8Array(16)),
      byte => byte.toString(16).padStart(2, "0")).join("");
    const request = {panel, token, ready: false};
    current = request;
    activity.show(panel);
    drawer.setAttribute("aria-label", Activity.panels[panel]);
    try {
      if (tabID === undefined) tabID = (await send({type: "page.tab", url: A.pageURL(location.href)})).id;
      if (request !== current) return;
      const frame = document.createElement("iframe");
      frame.title = "Thalamark " + Activity.panels[panel];
      frame.referrerPolicy = "no-referrer";
      if (panel === "share") frame.allow = "web-share; clipboard-write";
      frame.src = browser.runtime.getURL("panel.html") + "#" + panel + "/" + token + "/" + tabID;
      drawer.append(frame);
      drawerTimer = setTimeout(() => {
        if (request === current && !request.ready) fallback(panel);
      }, 2500);
    } catch {
      if (request === current) fallback(panel);
    }
  }

  function liveRange() {
    const currentSelection = document.getSelection();
    return currentSelection?.rangeCount === 1 && !currentSelection.isCollapsed ? currentSelection.getRangeAt(0) : null;
  }

  function sameBoundaries(first, next) {
    return first && next && first.startContainer === next.startContainer && first.endContainer === next.endContainer &&
      first.startOffset === next.startOffset && first.endOffset === next.endOffset;
  }

  function rememberSelection(range = liveRange()) {
    if (url !== A.pageURL(location.href)) return;
    if (!range) return;
    const text = range.toString();
    selection = text.trim() && text.length <= A.quoteLimit ? {range: range.cloneRange(), text, url} : null;
  }

  function collapseForSelection() {
    if (!activity?.expanded) return;
    closeDrawer();
    activity.expand(false);
  }

  function selectionChanged() {
    const range = liveRange();
    const changed = range && !sameBoundaries(observedRange, range);
    observedRange = range ? {
      startContainer: range.startContainer, endContainer: range.endContainer,
      startOffset: range.startOffset, endOffset: range.endOffset
    } : undefined;
    if (changed) {
      rememberSelection(range);
      collapseForSelection();
    }
    scheduleGeometry();
  }

  function scheduleGeometry() {
    if (geometryFrame !== undefined || (!fallbackRanges.length && !activity?.shell.isConnected)) return;
    geometryFrame = requestAnimationFrame(() => {
      geometryFrame = undefined;
      drawFallback();
      if (!activity?.shell.isConnected) return;
      const range = liveRange();
      const field = document.activeElement;
      const rectangles = range?.getClientRects();
      if (rectangles?.length) activity.protectHandles([rectangles[0], rectangles[rectangles.length - 1]]);
      else if (typeof field?.selectionStart === "number" && field.selectionEnd > field.selectionStart) {
        activity.protectHandles([field.getBoundingClientRect()]);
      } else activity.protectHandles([]);
    });
  }

  function currentIndex() {
    if (!enabled) return Anchors.makeIndex(document.body);
    return textIndex ??= Anchors.makeIndex(document.body);
  }

  function readSelection(requireEnabled = true) {
    const sourceURL = A.pageURL(location.href);
    if ((requireEnabled && !enabled) || url !== sourceURL || !document.body) return;
    let range = liveRange();
    if (!range && selection?.url === sourceURL) {
      const saved = selection.range;
      if (saved.startContainer.isConnected && saved.endContainer.isConnected && saved.toString() === selection.text) range = saved;
    }
    const anchor = range && Anchors.capture(currentIndex(), range);
    return anchor && {anchor, title: document.title, url: sourceURL};
  }

  async function send(message) {
    const reply = await browser.runtime.sendMessage(message);
    if (!reply || reply.error) throw new Error(reply?.error ?? "Thalamark is unavailable.");
    return reply;
  }

  function drawFallback() {
    overlays.replaceChildren();
    if (!enabled || !fallbackRanges.length) return;
    for (const {range, mark: color, style} of fallbackRanges) {
      for (const rect of range.getClientRects()) {
        if (!rect.width || !rect.height || rect.bottom < 0 || rect.top > innerHeight ||
            rect.right < 0 || rect.left > innerWidth) continue;
        const mark = document.createElement("span");
        Object.assign(mark.style, {position: "fixed", pointerEvents: "none", left: rect.left + "px", width: rect.width + "px"});
        if (style === "highlight") {
          Object.assign(mark.style, {background: markPaint[color], opacity: "0.58", top: rect.top + "px", height: rect.height + "px"});
        } else {
          Object.assign(mark.style, {top: (rect.bottom - 2) + "px",
            borderTop: "2px " + (style === "note" ? "dotted " : "solid ") + markPaint[color]});
        }
        overlays.append(mark);
      }
    }
  }

  function render() {
    resolved = {};
    fallbackRanges = [];
    if (supportsHighlight) {
      for (const style of Object.keys(A.styles)) for (const mark of Object.keys(markPaint)) CSS.highlights.delete(highlightFor(style, mark));
    }
    if (!enabled || !records.length || !document.body) {
      drawFallback();
      return;
    }
    const index = currentIndex();
    const locate = Anchors.resolver(index.text);
    const byAppearance = new Map();
    for (const {id, anchor, mark = "aqua", style = "highlight"} of records) {
      const position = locate(anchor);
      const matched = position ? Anchors.ranges(index, position) : [];
      resolved[id] = matched.length > 0;
      const name = highlightFor(style, mark);
      if (!byAppearance.has(name)) byAppearance.set(name, {mark, style, ranges: []});
      byAppearance.get(name).ranges.push(...matched);
    }
    if (supportsHighlight) {
      for (const [name, {style, ranges}] of byAppearance) {
        const highlight = new Highlight();
        if ("priority" in highlight && style !== "highlight") highlight.priority = 1;
        for (const range of ranges) highlight.add(range);
        CSS.highlights.set(name, highlight);
      }
    } else {
      for (const {mark, style, ranges} of byAppearance.values()) {
        for (const range of ranges) fallbackRanges.push({mark, style, range});
      }
      if (fallbackRanges.length) mount();
      drawFallback();
    }
  }

  function setEnabled(value) {
    enabled = value;
    if (enabled) {
      observer.observe(document.documentElement, {subtree: true, childList: true, characterData: true,
        attributes: true, attributeFilter: ["hidden", "aria-hidden", "contenteditable"]});
    } else {
      observer.disconnect();
      selection = null;
      observedRange = undefined;
      textIndex = undefined;
      records = [];
      render();
    }
  }

  async function refresh() {
    const currentURL = A.pageURL(location.href);
    if (url !== currentURL) {
      dismiss();
      url = currentURL;
      setEnabled(false);
    }
    const request = ++revision;
    try {
      const result = await send({type: "page.load", url});
      if (request !== revision || url !== A.pageURL(location.href)) return;
      setEnabled(result.enabled === true);
      records = result.records;
      render();
    } catch {
      if (request === revision) setEnabled(false);
    }
  }

  function scheduleRefresh() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(refresh, 80);
  }

  const observer = new MutationObserver(changes => {
    if (!changes.some(change => [...change.addedNodes, ...change.removedNodes].some(node => node !== host) ||
        change.type !== "childList")) return;
    textIndex = undefined;
    clearTimeout(renderTimer);
    renderTimer = setTimeout(render, 140);
  });

  document.addEventListener("selectionchange", selectionChanged);
  document.addEventListener("select", event => {
    const field = event.target;
    if (event.isTrusted && typeof field.selectionStart === "number" && field.selectionEnd > field.selectionStart) {
      selection = null;
      collapseForSelection();
      scheduleGeometry();
    }
  }, true);
  document.addEventListener("pointerdown", event => {
    if (event.isTrusted && event.target !== host) selection = null;
  }, true);
  addEventListener("scroll", scheduleGeometry, {capture: true, passive: true});
  addEventListener("resize", scheduleGeometry, {passive: true});
  window.visualViewport?.addEventListener("resize", scheduleGeometry, {passive: true});
  window.visualViewport?.addEventListener("scroll", scheduleGeometry, {passive: true});
  addEventListener("hashchange", scheduleRefresh);
  addEventListener("popstate", scheduleRefresh);
  addEventListener("pagehide", dismiss);
  addEventListener("pageshow", scheduleRefresh);
  // SPA history mutations do not always dispatch a navigation event.
  setInterval(() => {
    if (url !== A.pageURL(location.href)) refresh();
  }, 400);
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || url !== A.pageURL(location.href)) return;
    const changed = changes[A.pagePrefix + url];
    if (changed && enabled) {
      // Apply the committed snapshot to the page immediately and retire older loads.
      revision++;
      try {
        records = changed.newValue === undefined ? [] : A.anchors(A.decodeBucket(changed.newValue, url));
        render();
      } catch {
        scheduleRefresh();
      }
    } else if (changed) {
      scheduleRefresh();
    }
    if (Object.hasOwn(changes, A.sitePrefix + A.origin(url))) scheduleRefresh();
  });
  browser.runtime.onMessage.addListener((message, sender) => {
    if (sender.id !== browser.runtime.id || sender.tab) return;
    if (message?.type === "ui.toggle") {
      if (!activity?.shell.isConnected) {
        rememberSelection();
        showBar();
      } else dismiss();
      return Promise.resolve({available: true});
    }
    if (message?.type === "ui.deleted" && enabled && message.url === url) {
      const ids = message.ids ?? [message.id];
      if (!Array.isArray(ids) || !ids.length || ids.length > A.bulkLimit || !ids.every(A.validID)) return;
      const deleted = new Set(ids);
      revision++;
      records = records.filter(record => !deleted.has(record.id));
      render();
      return Promise.resolve({});
    }
    if (!["ui.context", "ui.selection", "ui.saved", "ui.page", "ui.closeDrawer", "ui.resizeDrawer"].includes(message?.type) ||
        (message.token !== undefined && message.token !== current?.token)) return;
    if (message.type === "ui.context") {
      // Context queries can originate from a paired frame or a trusted workspace.
      if (message.token && current) {
        current.ready = true;
        clearTimeout(drawerTimer);
      }
      return Promise.resolve({url: A.pageURL(location.href), title: document.title, panel: current?.panel, resolved});
    }
    if (message.type === "ui.selection") return Promise.resolve(readSelection());
    if (message.type === "ui.closeDrawer") {
      if (message.token && current) closeDrawer();
      return Promise.resolve({});
    }
    if (message.type === "ui.resizeDrawer") {
      if (message.token && current && Number.isSafeInteger(message.height) && message.height > 0) {
        drawer.style.setProperty("--thalamark-drawer-content-height", message.height + "px");
      }
      return Promise.resolve({});
    }
    if (message.type === "ui.page") {
      const sourceURL = A.pageURL(location.href);
      const page = PageTools.metadata(document, sourceURL);
      if (!page) return;
      if (message.panel === "share") {
        return Promise.resolve({...page, selection: readSelection(false)?.anchor.exact ?? ""});
      }
      if (message.panel === "reading" || message.panel === "info") {
        return Promise.resolve(PageTools.summarize(document, sourceURL, message.panel === "reading"));
      }
      return;
    }
    scheduleRefresh();
    return Promise.resolve({});
  });
  refresh();
})();
