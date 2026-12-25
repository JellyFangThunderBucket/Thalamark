"use strict";

globalThis.PrivateNavigation = (() => {
  const compactWidth = 238;
  const gap = 7;

  function placement(available, anchor, widths) {
    const total = widths.reduce((sum, width) => sum + width, 0) + gap * (widths.length - 1);
    const compact = widths.length > 1 && total > available;
    const width = Math.min(available, compact ? widths.at(-1) : total);
    return {compact, width, left: Math.max(0, Math.min(anchor, available - width))};
  }

  function svg(paths, cls) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    node.setAttribute("viewBox", "0 0 24 24");
    node.setAttribute("aria-hidden", "true");
    node.setAttribute("fill", "none");
    node.setAttribute("stroke", "currentColor");
    node.setAttribute("stroke-width", "1.8");
    node.setAttribute("stroke-linecap", "round");
    node.setAttribute("stroke-linejoin", "round");
    node.setAttribute("class", cls);
    for (const path of paths) {
      const el = document.createElementNS(node.namespaceURI, "path");
      el.setAttribute("d", path);
      node.append(el);
    }
    return node;
  }

  function backIcon() {
    return svg(["M19 12H5", "m11 6-6 6 6 6"], "private-drawer-back-icon");
  }

  function arrowIcon() {
    return svg(["m9 5 7 7-7 7"], "private-drawer-arrow");
  }

  function drawerIcon(name) {
    const icon = Activity.icon(name);
    icon.setAttribute("class", "private-drawer-row-icon");
    return icon;
  }

  function row(label, icon, action, {submenu = false, important = false} = {}) {
    const U = ThalamarkUI;
    const button = U.button(label, action);
    button.className = "private-row";
    if (important) button.classList.add("private-important");
    button.replaceChildren(Activity.icon(icon), U.element("span", label));
    if (submenu) {
      const arrow = U.element("span", "›");
      arrow.className = "private-arrow";
      arrow.setAttribute("aria-hidden", "true");
      button.append(arrow);
      button.setAttribute("aria-expanded", "false");
    }
    return button;
  }

  function animate(paint) {
    const spring = Activity.spring(paint);
    spring(0, true);
    spring(1);
    return () => spring(0, true);
  }

  function wipeInputs(node) {
    if (!node) return;
    for (const field of node.querySelectorAll("input, textarea")) field.value = "";
  }

  // The workspace calls show only after real Archive authentication.
  function create(root) {
    const U = ThalamarkUI;
    const handKey = globalThis.AnnotationData?.handKey ?? "launcher-hand:v1";
    const validHand = value => value === "left" || value === "right";
    let layer;
    let topbar;
    let brandGroup;
    let utilityGroup;
    let mainCanvas;
    let scrim;
    let drawer;
    let drawerTrigger;
    let drawerNavBtn;
    let drawerTitle;
    let drawerBody;
    let dotTrigger;
    let dotPopover;
    let searchTrigger;
    let searchBar;
    let searchInput;
    let sheet;
    let sheetNavBtn;
    let sheetTitle;
    let sheetBody;
    let toastNode;
    let toastTimer;
    let listeners;
    let handObserved = false;
    let hand = "left";
    let drawerStack = [];
    let sheetStack = [];
    let drawerOpen = false;
    let dotOpen = false;
    let searchOpen = false;
    let mainCleanup;
    let stopLayer;
    let stopDrawer;
    let stopPopover;
    let stopSheet;
    let onSearchChange;
    let onSearchClose;

    function applyHand(value) {
      hand = validHand(value) ? value : "left";
      if (layer) layer.dataset.hand = hand;
    }

    function syncScrim() {
      if (!scrim) return;
      const covered = drawerOpen || sheetStack.length > 0;
      scrim.hidden = !covered;
      topbar.inert = mainCanvas.inert = covered;
    }

    function animateDrawer(panel) {
      return animate(position => {
        const opacity = Math.max(0, Math.min(1, position));
        const direction = hand === "right" ? 1 : -1;
        panel.style.setProperty("--drawer-travel", (1 - position) * direction * 16 + "px");
        panel.style.setProperty("--panel-opacity", opacity);
        scrim.style.setProperty("--scrim-opacity", opacity);
      });
    }

    function closePopover(restoreFocus = false) {
      if (!dotOpen || !dotPopover) return;
      dotOpen = false;
      dotPopover.hidden = true;
      dotTrigger?.setAttribute("aria-expanded", "false");
      stopPopover?.();
      stopPopover = undefined;
      if (restoreFocus) dotTrigger?.focus({preventScroll: true});
    }

    function clearDrawerStack() {
      for (const entry of drawerStack.splice(0).reverse()) entry.cleanup?.();
      wipeInputs(drawerBody);
      drawerBody?.replaceChildren();
    }

    function closeDrawer(restoreFocus = false) {
      if (!drawerOpen || !drawer) return;
      drawerOpen = false;
      drawer.hidden = true;
      drawer.setAttribute("aria-hidden", "true");
      drawerTrigger?.setAttribute("aria-expanded", "false");
      stopDrawer?.();
      stopDrawer = undefined;
      clearDrawerStack();
      syncScrim();
      if (restoreFocus) drawerTrigger?.focus({preventScroll: true});
    }

    function closeSheetFrom(index) {
      for (const entry of sheetStack.splice(index).reverse()) {
        entry.cleanup?.();
        wipeInputs(entry.content);
      }
      if (!sheet) return;
      if (!sheetStack.length) {
        sheet.hidden = true;
        sheetBody?.replaceChildren();
        stopSheet?.();
        stopSheet = undefined;
      } else {
        renderSheetTop();
      }
      syncScrim();
    }

    function closeSheets(restoreFocus = false) {
      if (!sheetStack.length) return;
      const trigger = sheetStack[0]?.trigger;
      closeSheetFrom(0);
      if (restoreFocus) trigger?.focus?.({preventScroll: true});
    }

    function closeSearch(notify = false) {
      if (!searchOpen || !searchBar) return;
      searchOpen = false;
      searchBar.hidden = true;
      brandGroup.inert = utilityGroup.inert = false;
      searchTrigger?.setAttribute("aria-expanded", "false");
      if (searchInput) searchInput.value = "";
      if (notify) onSearchClose?.();
    }

    function renderDrawerTop() {
      const current = drawerStack.at(-1);
      if (!current || !drawerBody) return;
      const isRoot = drawerStack.length <= 1;
      drawerTitle.textContent = current.title;
      const navLabel = isRoot ? "Close menu" : "Back";
      drawerNavBtn.setAttribute("aria-label", navLabel);
      drawerNavBtn.title = navLabel;
      drawerNavBtn.replaceChildren(isRoot ? Activity.icon("close") : backIcon());
      drawerBody.replaceChildren();
      for (const section of current.sections ?? []) {
        if (section.divider) {
          const hr = U.element("hr");
          hr.className = "private-drawer-divider";
          hr.setAttribute("aria-hidden", "true");
          drawerBody.append(hr);
        }
        if (section.label) {
          const label = U.element("div", section.label);
          label.className = "private-drawer-section";
          drawerBody.append(label);
        }
        for (const item of section.rows ?? []) {
          const button = U.button(item.label, event => item.action?.(event, button));
          button.className = "private-drawer-row";
          if (item.active) button.setAttribute("aria-current", "page");
          const textWrap = U.element("span");
          textWrap.className = "private-drawer-row-text";
          textWrap.append(U.element("span", item.label));
          if (item.sub) {
            const sub = U.element("span", item.sub);
            sub.className = "private-drawer-row-sub";
            textWrap.append(sub);
          }
          button.replaceChildren(drawerIcon(item.icon), textWrap);
          if (item.submenu) button.append(arrowIcon());
          drawerBody.append(button);
        }
      }
    }

    function renderSheetTop() {
      const current = sheetStack.at(-1);
      if (!current || !sheetBody) return;
      const nested = sheetStack.length > 1;
      sheetTitle.textContent = current.title;
      const navLabel = nested ? "Back" : "Close";
      sheetNavBtn.setAttribute("aria-label", navLabel);
      sheetNavBtn.title = navLabel;
      sheetNavBtn.replaceChildren(nested ? backIcon() : Activity.icon("close"));
      sheetBody.replaceChildren(current.content);
      if (current.focus !== false) {
        const first = current.content.querySelector?.("button, input, select, textarea, a") ?? sheetNavBtn;
        if (first && !first.matches?.("input[type=password], input[type=text], input[type=search]")) {
          first.focus?.({preventScroll: true});
        } else {
          sheet.tabIndex = -1;
          sheet.focus?.({preventScroll: true});
        }
      }
    }

    function back() {
      if (sheetStack.length > 1) {
        const trigger = sheetStack.at(-1)?.trigger;
        closeSheetFrom(sheetStack.length - 1);
        trigger?.focus?.({preventScroll: true});
        return;
      }
      if (sheetStack.length === 1) {
        closeSheets(true);
        return;
      }
      if (drawerOpen && drawerStack.length > 1) {
        const finished = drawerStack.pop();
        finished.cleanup?.();
        renderDrawerTop();
        drawerBody.querySelector?.("button")?.focus?.({preventScroll: true});
        return;
      }
      if (drawerOpen) {
        closeDrawer(true);
        return;
      }
      if (dotOpen) {
        closePopover(true);
        return;
      }
      if (searchOpen) {
        closeSearch(true);
        searchTrigger?.focus?.({preventScroll: true});
      }
    }

    function toast(message) {
      if (!toastNode || !message) return;
      toastNode.textContent = message;
      toastNode.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        if (toastNode) {
          toastNode.hidden = true;
          toastNode.textContent = "";
        }
      }, 2400);
    }

    function handleOutside(event) {
      if (!dotOpen) return;
      if (!dotPopover.contains(event.target) && !dotTrigger.contains(event.target)) closePopover(false);
    }

    function handleKeydown(event) {
      if (!event.isTrusted) return;
      if (root.querySelector?.("dialog[open]")) return;
      if (event.key === "Escape") {
        if (sheetStack.length || drawerOpen || dotOpen || searchOpen) {
          event.preventDefault();
          back();
        }
        return;
      }
      if (dotOpen && dotPopover.contains(document.activeElement) && ["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) {
        const items = [...dotPopover.querySelectorAll(".private-popover-item:not(:disabled)")];
        if (!items.length) return;
        const index = items.indexOf(document.activeElement);
        event.preventDefault();
        if (event.key === "Home") items[0].focus();
        else if (event.key === "End") items.at(-1).focus();
        else {
          const offset = event.key === "ArrowDown" ? 1 : -1;
          items[(index + offset + items.length) % items.length].focus();
        }
      }
    }

    function remove() {
      if (!layer) return;
      clearTimeout(toastTimer);
      closePopover(false);
      closeDrawer(false);
      closeSheets(false);
      closeSearch(false);
      mainCleanup?.();
      mainCleanup = undefined;
      wipeInputs(mainCanvas);
      mainCanvas?.replaceChildren();
      listeners?.abort();
      listeners = undefined;
      stopLayer?.();
      stopLayer = undefined;
      layer.remove();
      root.classList.remove("has-private-navigation");
      delete document.documentElement.dataset.appearance;
      layer = topbar = brandGroup = utilityGroup = mainCanvas = scrim = drawer = drawerTrigger = drawerNavBtn = drawerTitle = drawerBody = undefined;
      dotTrigger = dotPopover = searchTrigger = searchBar = searchInput = undefined;
      sheet = sheetNavBtn = sheetTitle = sheetBody = toastNode = undefined;
      onSearchChange = onSearchClose = undefined;
      handObserved = false;
    }

    function show(config = {}) {
      if (layer || document.visibilityState === "hidden") return;
      const options = Array.isArray(config) ? {} : config;
      listeners = new AbortController();
      layer = U.element("div");
      layer.className = "private-layer";
      layer.dataset.hand = hand;

      if (globalThis.browser?.storage?.local) {
        browser.storage.local.get(handKey).then(items => {
          if (!handObserved && layer) applyHand(items[handKey]);
        }).catch(() => {});
        const watchHand = (changes, area) => {
          if (area !== "local" || !Object.hasOwn(changes, handKey)) return;
          handObserved = true;
          applyHand(changes[handKey].newValue);
        };
        browser.storage.onChanged?.addListener(watchHand);
        listeners.signal.addEventListener("abort", () => {
          browser.storage.onChanged?.removeListener(watchHand);
        }, {once: true});
      }

      topbar = U.element("header");
      topbar.className = "private-topbar";
      brandGroup = U.element("div");
      brandGroup.className = "private-brand-group";
      drawerTrigger = U.button("Open Archive menu", () => {
        if (drawerOpen) closeDrawer(false);
        else if (options.onOpenDrawer) options.onOpenDrawer();
      });
      drawerTrigger.className = "private-icon-btn private-drawer-trigger";
      drawerTrigger.replaceChildren(Activity.icon("thalamark"));
      drawerTrigger.setAttribute("aria-label", "Open Archive menu");
      drawerTrigger.setAttribute("aria-expanded", "false");
      drawerTrigger.setAttribute("aria-controls", "private-archive-drawer");
      const brandTitle = U.element("span", options.title ?? "Archive");
      brandTitle.className = "private-brand-title";
      brandGroup.append(drawerTrigger, brandTitle);

      utilityGroup = U.element("div");
      utilityGroup.className = "private-utility-group";
      if (options.onSearchChange) {
        onSearchChange = options.onSearchChange;
        onSearchClose = options.onSearchClose;
        searchTrigger = U.button("Search Archive", () => openSearch());
        searchTrigger.className = "private-icon-btn";
        searchTrigger.replaceChildren(Activity.icon("search"));
        searchTrigger.setAttribute("aria-label", "Search Archive");
        searchTrigger.setAttribute("aria-expanded", "false");
        utilityGroup.append(searchTrigger);
      }

      dotTrigger = U.button("Archive controls", () => {
        if (dotOpen) closePopover(false);
        else openPopover(options.dotItems ?? []);
      });
      dotTrigger.className = "private-icon-btn private-dot-trigger";
      dotTrigger.replaceChildren(Activity.icon("settings"));
      dotTrigger.setAttribute("aria-label", "Archive controls");
      dotTrigger.setAttribute("aria-haspopup", "menu");
      dotTrigger.setAttribute("aria-expanded", "false");
      dotTrigger.setAttribute("aria-controls", "private-dot-popover");
      utilityGroup.append(dotTrigger);

      topbar.append(brandGroup, utilityGroup);

      if (options.onSearchChange) {
        searchBar = U.element("div");
        searchBar.className = "private-search-bar";
        searchBar.hidden = true;
        const searchBack = U.button("Close search", () => {
          closeSearch(true);
          searchTrigger?.focus?.({preventScroll: true});
        });
        searchBack.className = "private-icon-btn private-search-back";
        searchBack.replaceChildren(backIcon());
        searchBack.setAttribute("aria-label", "Close search");
        searchInput = U.input("search", 1024);
        searchInput.className = "private-search-input";
        searchInput.placeholder = "Search names, folders, or types";
        searchInput.autocomplete = "off";
        searchInput.spellcheck = false;
        searchInput.setAttribute("aria-label", "Search Archive");
        searchInput.addEventListener("input", () => onSearchChange?.(searchInput.value));
        searchBar.append(searchBack, searchInput);
        topbar.append(searchBar);
      }

      mainCanvas = U.element("main");
      mainCanvas.className = "private-main";
      mainCanvas.setAttribute("aria-label", "Archive files");

      scrim = U.element("div");
      scrim.className = "private-scrim";
      scrim.hidden = true;
      scrim.addEventListener("click", event => {
        if (!event.isTrusted) return;
        if (sheetStack.length) closeSheets(true);
        else closeDrawer(true);
      });

      drawer = U.element("section");
      drawer.id = "private-archive-drawer";
      drawer.className = "private-drawer";
      drawer.hidden = true;
      drawer.setAttribute("aria-hidden", "true");
      drawer.setAttribute("role", "dialog");
      drawer.setAttribute("aria-modal", "true");
      drawer.setAttribute("aria-labelledby", "private-archive-drawer-title");
      const drawerHeader = U.element("div");
      drawerHeader.className = "private-drawer-header";
      drawerNavBtn = U.button("Close menu", () => back());
      drawerNavBtn.className = "private-icon-btn";
      const drawerMark = U.element("div");
      drawerMark.className = "private-drawer-mark";
      drawerTitle = U.element("h2", "Archive");
      drawerTitle.id = "private-archive-drawer-title";
      drawerMark.append(Activity.icon("thalamark"), drawerTitle);
      drawerHeader.append(drawerNavBtn, drawerMark);
      drawerBody = U.element("nav");
      drawerBody.className = "private-drawer-body";
      drawerBody.setAttribute("aria-label", "Archive navigation");
      drawer.append(drawerHeader, drawerBody);

      dotPopover = U.element("div");
      dotPopover.id = "private-dot-popover";
      dotPopover.className = "private-dot-popover";
      dotPopover.hidden = true;
      dotPopover.setAttribute("role", "menu");
      dotPopover.setAttribute("aria-label", "Archive controls");

      sheet = U.element("section");
      sheet.className = "private-sheet";
      sheet.hidden = true;
      sheet.setAttribute("role", "dialog");
      sheet.setAttribute("aria-modal", "true");
      sheet.setAttribute("aria-labelledby", "private-archive-panel-title");
      const sheetHeader = U.element("header");
      sheetHeader.className = "private-sheet-header";
      sheetNavBtn = U.button("Close", () => back());
      sheetNavBtn.className = "private-icon-btn";
      sheetTitle = U.element("h2", "");
      sheetTitle.id = "private-archive-panel-title";
      sheetHeader.append(sheetNavBtn, sheetTitle);
      sheetBody = U.element("div");
      sheetBody.className = "private-sheet-body";
      sheet.append(sheetHeader, sheetBody);

      toastNode = U.element("p");
      toastNode.className = "private-toast";
      toastNode.hidden = true;
      toastNode.setAttribute("role", "status");

      layer.append(topbar, mainCanvas, scrim, drawer, dotPopover, sheet, toastNode);
      root.append(layer);
      document.documentElement.dataset.appearance = "archive";
      root.classList.add("has-private-navigation");
      stopLayer = animate(position => {
        layer.style.setProperty("--console-shift", (1 - position) * 10 + "px");
        layer.style.setProperty("--console-opacity", Math.max(0, Math.min(1, position)));
      });
      document.addEventListener("pointerdown", handleOutside, {signal: listeners.signal});
      document.addEventListener("keydown", handleKeydown, {signal: listeners.signal});
    }

    function openPopover(items) {
      if (!layer || !dotPopover) return;
      closeDrawer(false);
      closeSheets(false);
      dotPopover.replaceChildren();
      const eyebrow = U.element("div", "Archive session");
      eyebrow.className = "private-popover-eyebrow";
      dotPopover.append(eyebrow);
      const list = typeof items === "function" ? items() : items;
      for (const item of list) {
        if (item.divider) {
          const hr = U.element("hr");
          hr.className = "private-drawer-divider";
          hr.setAttribute("aria-hidden", "true");
          dotPopover.append(hr);
          continue;
        }
        const btn = U.button(item.label, event => {
          closePopover(false);
          item.action?.(event, dotTrigger);
        });
        btn.className = "private-popover-item";
        if (item.important) btn.classList.add("private-important");
        btn.setAttribute("role", "menuitem");
        btn.replaceChildren(drawerIcon(item.icon), U.element("span", item.label));
        if (item.detail) btn.append(U.element("small", item.detail));
        dotPopover.append(btn);
      }
      dotOpen = true;
      dotPopover.hidden = false;
      dotTrigger.setAttribute("aria-expanded", "true");
      dotPopover.querySelector("button:not(:disabled)")?.focus({preventScroll: true});
      stopPopover = animate(position => {
        dotPopover.style.setProperty("--popover-travel", (1 - position) * -6 + "px");
        dotPopover.style.setProperty("--popover-opacity", Math.max(0, Math.min(1, position)));
      });
    }

    function openDrawer(menu) {
      if (!layer || !drawer) return;
      closePopover(false);
      closeSheets(false);
      clearDrawerStack();
      drawerStack.push(menu);
      drawerOpen = true;
      drawer.hidden = false;
      drawer.setAttribute("aria-hidden", "false");
      drawerTrigger.setAttribute("aria-expanded", "true");
      renderDrawerTop();
      syncScrim();
      stopDrawer = animateDrawer(drawer);
      drawerNavBtn.focus({preventScroll: true});
    }

    function pushDrawer(menu) {
      if (!drawerOpen) return openDrawer(menu);
      drawerStack.push(menu);
      renderDrawerTop();
      drawerBody.scrollTop = 0;
      drawerNavBtn.focus({preventScroll: true});
    }

    function openSearch() {
      if (!layer || !searchBar) return;
      closeDrawer(false);
      closePopover(false);
      closeSheets(false);
      searchOpen = true;
      searchBar.hidden = false;
      searchTrigger.setAttribute("aria-expanded", "true");
      searchInput.focus({preventScroll: true});
      brandGroup.inert = utilityGroup.inert = true;
    }

    function setMain(content, cleanup) {
      if (!mainCanvas) return;
      mainCleanup?.();
      mainCleanup = cleanup;
      wipeInputs(mainCanvas);
      mainCanvas.replaceChildren(content);
    }

    function pushSheet(title, content, {trigger, cleanup, focus = true} = {}) {
      if (!layer || !sheet) return;
      closeDrawer(false);
      closePopover(false);
      const opening = sheetStack.length === 0;
      sheetStack.push({title, content, trigger, cleanup, focus});
      sheet.hidden = false;
      syncScrim();
      renderSheetTop();
      if (opening) stopSheet = animateDrawer(sheet);
    }

    function openSheet(title, content, options) {
      closeSheetFrom(0);
      pushSheet(title, content, options);
    }

    // Legacy compatibility shim for open/push calls
    function open(name, title, content, options) {
      if (name === "Files" && !options?.sheet) setMain(content, options?.cleanup);
      else openSheet(title, content, options);
    }

    return {
      show, setMain, openDrawer, pushDrawer, closeDrawer, closePopover,
      openSearch, closeSearch, openSheet, pushSheet, closeSheets,
      open, push: pushSheet, remove, back, toast
    };
  }

  return {create, row, placement};
})();

if (typeof module !== "undefined") module.exports = globalThis.PrivateNavigation;
