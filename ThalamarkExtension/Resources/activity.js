"use strict";

globalThis.Activity = (() => {
  const P = globalThis.PageTools ?? require("./page-tools.js");
  if (!globalThis.Solstice) require("./solstice.js");
  const panels = P.panels;
  const primary = P.primary;
  const A = AnnotationData;
  const minimumDrawer = 128;
  const railWidth = 46;
  const oppositeSpace = 58;
  const keyboardStep = 16;
  const selectionPadding = 16;
  const widthKey = "drawer-width:v1";
  const paths = {
    annotations: ["M6 3h9l4 4v14H6z", "M14 3v5h5", "M9 12h7m-7 4h7"],
    thalamark: ["M51 36H39L34 38 31 42V84L33 89 38 92H66", "M58 73 94 37"],
    highlight: ["m4 15 10-10 5 5L9 20H4z", "m12 7 5 5", "M4 22h16"],
    underline: ["M6 4v8a6 6 0 0 0 12 0V4M4 21h16"],
    notebook: ["M5 4h14v17H5z", "M9 4v17m3-12h4m-4 4h4"],
    search: ["M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13z", "m16 16 4 4"],
    share: ["M12 16V3m-4 4 4-4 4 4", "M6 12H4v8h16v-8h-2"],
    bookmarks: ["M7 4h10v16l-5-4-5 4z"],
    reading: ["M12 6v14", "M3 5c4-2 6-1 9 1 3-2 5-3 9-1v13c-4-2-6-1-9 1-3-2-5-3-9-1z"],
    info: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 11v6m0-10v.1"],
    clock: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 7v5l3 2"],
    settings: ["M10 3h4l.6 2.2 1.9 1.1 2.2-.6 2 3.4-1.6 1.6v2.2l1.6 1.6-2 3.4-2.2-.6-1.9 1.1L14 21h-4l-.6-2.2-1.9-1.1-2.2.6-2-3.4 1.6-1.6v-2.2L3.3 9.5l2-3.4 2.2.6 1.9-1.1z",
      "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"],
    dismiss: ["m14 6-6 6 6 6"],
    file: ["M6 3h9l4 4v14H6z", "M14 3v5h5"],
    folder: ["M3 7h7l2 2h9v11H3z"],
    "new-folder": ["M3 7h7l2 2h9v11H3z", "M9 14h6m-3-3v6"],
    list: ["M8 6h12M8 12h12M8 18h12M4 6h.1M4 12h.1M4 18h.1"],
    grid: ["M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"],
    import: ["M12 3v12m-4-4 4 4 4-4", "M4 15v5h16v-5"],
    photo: ["M3 5h18v14H3z", "m4 17 6-6 4 4 3-3 4 5", "M16 8v.1"],
    preview: ["M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z", "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"],
    lock: ["M5 10h14v11H5z", "M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"],
    unlock: ["M5 10h14v11H5z", "M8 10V7a4 4 0 0 1 7-2m-3 9v3"],
    close: ["m6 6 12 12M18 6 6 18"],
    delete: ["M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"]
  };

  const css = `
    :host, .thalamark-shell {
      ${Solstice.declarations}
      color-scheme: only light;
      font: 15px/1.32 system-ui, sans-serif;
      color: var(--solstice-structure);
      --thalamark-rule: color-mix(in srgb, var(--solstice-structure) 22%, var(--solstice-paper));
      --thalamark-surface: var(--solstice-paper);
      --thalamark-active: var(--solstice-active);
    }
    .thalamark-shell {
      --thalamark-rail: 46px;
      --thalamark-launch-size: 48px;
      --thalamark-gap: 8px;
      --thalamark-left: calc(env(safe-area-inset-left, 0px) + var(--thalamark-gap));
      --thalamark-right: calc(env(safe-area-inset-right, 0px) + var(--thalamark-gap));
      --thalamark-bottom: calc(env(safe-area-inset-bottom, 0px) + var(--thalamark-gap) + var(--thalamark-selection-lift, 0px));
      --thalamark-available-height: max(0px, calc(var(--thalamark-viewport-height, 100dvh) - env(safe-area-inset-top, 0px) - var(--thalamark-bottom) - var(--thalamark-gap)));
      position: absolute;
      inset: 0;
      direction: ltr;
      pointer-events: none;
    }
    .thalamark-shell [hidden], .thalamark-shell[hidden] { display: none !important; }
    .thalamark-launcher, .thalamark-rail {
      position: absolute;
      box-sizing: border-box;
      left: var(--thalamark-left);
      border: 1px solid var(--thalamark-rule);
      background: var(--thalamark-surface);
      box-shadow: 0 4px 14px color-mix(in srgb, var(--solstice-structure) 17%, transparent);
      pointer-events: auto;
    }
    .thalamark-shell[data-hand="right"] :is(.thalamark-launcher, .thalamark-rail) {
      left: auto;
      right: var(--thalamark-right);
    }
    .thalamark-launcher {
      display: grid;
      place-items: center;
      bottom: var(--thalamark-bottom);
      width: var(--thalamark-launch-size);
      height: var(--thalamark-launch-size);
      min-height: 0;
      margin: 0;
      padding: 0;
      border-radius: 15px;
      color: inherit;
      cursor: pointer;
      touch-action: manipulation;
      -webkit-touch-callout: none;
    }
    .thalamark-launcher svg { width: 24px; height: 24px; }
    .thalamark-launcher[data-selection-blocked] { visibility: hidden; pointer-events: none; }
    .thalamark-launcher[aria-expanded="true"], .thalamark-launcher:active { background: var(--thalamark-active); }
    .thalamark-rail {
      bottom: calc(var(--thalamark-bottom) + var(--thalamark-launch-size) + var(--thalamark-gap));
      width: var(--thalamark-launch-size);
      max-height: calc(var(--thalamark-available-height) - var(--thalamark-launch-size) - var(--thalamark-gap));
      display: flex;
      flex-direction: column;
      padding-block: 2px;
      overflow: auto;
      scrollbar-width: none;
      overscroll-behavior: contain;
      border-radius: 13px;
      transform: translateY(var(--thalamark-rail-travel, 0px));
      opacity: var(--thalamark-rail-opacity, 1);
    }
    .thalamark-rail[inert] { pointer-events: none; }
    .thalamark-rail button {
      flex: 0 0 44px;
      width: 100%;
      min-height: 44px;
      box-sizing: border-box;
      display: grid;
      place-items: center;
      margin: 0;
      padding: 0;
      border: 0;
      border-radius: 6px;
      color: inherit;
      background: transparent;
      font: inherit;
      cursor: pointer;
      touch-action: manipulation;
      -webkit-touch-callout: none;
    }
    .thalamark-rail button svg { display: block; width: 20px; height: 20px; }
    .thalamark-rail button[aria-expanded="true"], .thalamark-rail button:active {
      background: var(--thalamark-active);
      box-shadow: inset 2px 0 currentColor;
    }
    .thalamark-shell[data-hand="right"] .thalamark-rail button[aria-expanded="true"] {
      box-shadow: inset -2px 0 currentColor;
    }
    @media (hover: hover) {
      .thalamark-rail button:hover, .thalamark-launcher:hover { background: var(--thalamark-active); }
    }
    .thalamark-shell button:focus-visible { outline: 2px solid currentColor; outline-offset: -3px; }
    .thalamark-separator {
      flex: 0 0 1px;
      margin: 2px 10px;
      background: var(--thalamark-rule);
    }
    .thalamark-drawer-track {
      --thalamark-drawer-side: 1;
      position: absolute;
      bottom: var(--thalamark-bottom);
      left: calc(var(--thalamark-left) + var(--thalamark-launch-size) + var(--thalamark-gap));
      height: var(--thalamark-available-height);
      pointer-events: none;
      transform: var(--thalamark-drawer-transform, none);
      opacity: var(--thalamark-drawer-opacity, 1);
    }
    .thalamark-shell[data-hand="right"] .thalamark-drawer-track {
      --thalamark-drawer-side: -1;
      right: calc(var(--thalamark-right) + var(--thalamark-launch-size) + var(--thalamark-gap));
      left: auto;
    }
    @media (min-width: 820px) {
      .thalamark-drawer-track { height: min(620px, var(--thalamark-available-height)); }
    }
    .thalamark-drawer {
      box-sizing: border-box;
      inline-size: var(--thalamark-drawer-width, 38vw);
      height: 100%;
      padding: 0;
      overflow: auto;
      overscroll-behavior: contain;
      color: var(--solstice-structure);
      background: var(--solstice-paper);
      border: 1px solid var(--thalamark-rule);
      border-radius: 14px;
      box-shadow: 0 5px 18px color-mix(in srgb, var(--solstice-structure) 13%, transparent);
      pointer-events: none;
    }
    .thalamark-drawer:has(> iframe) { overflow: hidden; }
    .thalamark-drawer.is-open { pointer-events: auto; }
    .thalamark-drawer.is-open.drawer-body { padding: 12px; }
    .thalamark-drawer.is-open.thalamark-reader {
      inline-size: calc(var(--thalamark-viewport-width, 100vw) - var(--thalamark-left) - var(--thalamark-right) - var(--thalamark-launch-size) - var(--thalamark-gap));
    }
    .thalamark-resize {
      position: absolute;
      z-index: 1;
      right: -28px;
      top: calc(50% - 24px);
      width: 44px;
      height: 48px;
      cursor: ew-resize;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
      pointer-events: auto;
    }
    .thalamark-shell[data-hand="right"] .thalamark-resize { left: -28px; right: auto; }
    .thalamark-resize::before {
      content: "";
      position: absolute;
      inset: 9px auto 9px 11px;
      width: 9px;
      background: var(--thalamark-surface);
      border: 1px solid var(--solstice-structure);
      border-radius: 4px;
      box-shadow: inset 4px 0 var(--thalamark-rule);
    }
    .thalamark-shell[data-hand="right"] .thalamark-resize::before { left: auto; right: 11px; }
    .thalamark-resize:is(:focus-visible, :active)::before {
      background: var(--thalamark-active);
      outline: 2px solid currentColor;
      outline-offset: 2px;
    }
    .thalamark-drawer iframe {
      display: block;
      width: 100%;
      height: 100%;
      border: 0;
    }
    .thalamark-fallback {
      padding: 8px;
      margin: 0;
      font: 15px/1.32 system-ui, sans-serif;
      overflow-wrap: anywhere;
    }
    .thalamark-fallback button {
      min-height: 44px;
      width: 100%;
      font: inherit;
      touch-action: manipulation;
    }
    @media (prefers-contrast: more) {
      :host, .thalamark-shell { --thalamark-rule: var(--solstice-structure); }
      .thalamark-rail button[aria-expanded="true"] { outline: 1px solid currentColor; outline-offset: -3px; }
    }
    .thalamark-shell[data-theme="pixel"] { --pixel-edge-offset: 3px; }
    .thalamark-shell[data-theme="pixel"][data-hand="right"] { --pixel-edge-offset: -3px; }
    .thalamark-shell[data-theme="pixel"] :is(.thalamark-launcher, .thalamark-rail, .thalamark-drawer) {
      border: 2px solid var(--solstice-structure);
      border-radius: 0;
      box-shadow: var(--pixel-edge-offset) 3px 0 var(--solstice-structure);
    }
    .thalamark-shell[data-theme="pixel"] .thalamark-rail button { border-radius: 0; }
    .thalamark-shell[data-theme="pixel"] svg { stroke-linecap: square; stroke-linejoin: miter; }
    .thalamark-shell[data-theme="pixel"] .thalamark-launcher { background: var(--solstice-primary); }
    .thalamark-shell[data-theme="pixel"] .thalamark-launcher[aria-expanded="true"] { background: var(--solstice-active); }
    .thalamark-shell[data-theme="pixel"] .thalamark-launcher:active { box-shadow: none; }
    @media (prefers-reduced-motion: no-preference) {
      .thalamark-shell[data-theme="pixel"] .thalamark-drawer.is-open {
        animation: thalamark-pixel-reveal 150ms steps(5, end);
      }
      @keyframes thalamark-pixel-reveal {
        from { clip-path: inset(0 0 100% 0); }
        to { clip-path: inset(0); }
      }
    }
  `;

  function icon(name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", name === "thalamark" ? "21 20 85 85" : "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", name === "thalamark" ? "11" : "1.6");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("stroke-linecap", "round");
    for (const line of paths[name]) {
      const stroke = document.createElementNS(svg.namespaceURI, "path");
      stroke.setAttribute("d", line);
      svg.append(stroke);
    }
    return svg;
  }

  function styles(root) {
    if ("adoptedStyleSheets" in root && typeof CSSStyleSheet.prototype.replaceSync === "function") {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
    } else {
      const style = document.createElement("style");
      style.textContent = css;
      (root.head ?? root).append(style);
    }
  }

  function resizeHandle(shell, drawer) {
    const handle = document.createElement("div");
    handle.className = "thalamark-resize";
    handle.hidden = true;
    handle.tabIndex = 0;
    handle.setAttribute("role", "separator");
    handle.setAttribute("aria-label", "Resize drawer");
    handle.setAttribute("aria-orientation", "vertical");
    handle.setAttribute("aria-controls", drawer.id);
    handle.title = "Resize drawer";
    const storage = browser.storage.local;
    let preferred;
    let initialRead = true;
    let available = 0;
    let width = 0;
    let min = 0;
    let max = 0;
    let drag;

    function paint(value = preferred ?? available * 0.38) {
      width = Math.max(min, Math.min(max, Math.round(value)));
      shell.style.setProperty("--thalamark-drawer-width", width + "px");
      handle.setAttribute("aria-valuenow", width);
      handle.setAttribute("aria-valuetext", width + " pixels");
    }

    function restore(value) {
      preferred = Number.isFinite(value) && value > 0 ? value : undefined;
      if (!drag) paint();
    }

    storage.get(widthKey).then(settings => {
      if (initialRead) restore(settings[widthKey]);
    }).catch(() => {});
    browser.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !Object.hasOwn(changes, widthKey)) return;
      initialRead = false;
      restore(changes[widthKey].newValue);
    });

    function save() {
      if (!width) return;
      preferred = width;
      initialRead = false;
      storage.set({[widthKey]: width}).catch(() => {});
    }

    function end(commit) {
      if (!drag) return;
      const {id, startWidth} = drag;
      drag = undefined;
      if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id);
      if (commit && width !== startWidth) save();
      else paint();
    }

    handle.addEventListener("pointerdown", event => {
      if (!event.isTrusted || !event.isPrimary || event.button !== 0 || drag || min === max) return;
      event.preventDefault();
      handle.setPointerCapture(event.pointerId);
      drag = {id: event.pointerId, x: event.clientX, startWidth: width};
    });
    handle.addEventListener("pointermove", event => {
      if (!event.isTrusted || event.pointerId !== drag?.id) return;
      paint(drag.startWidth + drawerDelta(shell.dataset.hand, event.clientX - drag.x));
    });
    handle.addEventListener("pointerup", event => {
      if (event.isTrusted && event.pointerId === drag?.id) end(true);
    });
    for (const type of ["pointercancel", "lostpointercapture"]) {
      handle.addEventListener(type, event => {
        if (event.isTrusted && event.pointerId === drag?.id) end(false);
      });
    }
    handle.addEventListener("keydown", event => {
      if (!event.isTrusted) return;
      const step = drawerDelta(shell.dataset.hand, keyboardStep);
      const target = {ArrowLeft: width - step, ArrowRight: width + step, Home: min, End: max};
      if (!Object.hasOwn(target, event.key)) return;
      event.preventDefault();
      const previous = width;
      paint(target[event.key]);
      if (width !== previous) save();
    });
    return {
      handle,
      cancel() { end(false); },
      resize(viewportWidth) {
        available = viewportWidth;
        max = Math.max(0, Math.floor(available - railWidth - Math.max(oppositeSpace, available * .16)));
        min = Math.min(minimumDrawer, max);
        end(false);
        paint();
        handle.setAttribute("aria-valuemin", min);
        handle.setAttribute("aria-valuemax", max);
      },
      show(visible) {
        if (!visible) end(false);
        handle.hidden = !visible;
      }
    };
  }

  function drawerDelta(hand, movement) { return hand === "right" ? -movement : movement; }

  function selectionClearance(button, handles, limit) {
    let top = button.top;
    const height = button.bottom - button.top;
    const relevant = handles.filter(rect => rect.right + selectionPadding > button.left &&
      rect.left - selectionPadding < button.right).sort((a, b) => b.top - a.top);
    for (const rect of relevant) {
      if (rect.bottom + selectionPadding > top && rect.top - selectionPadding < top + height) {
        top = rect.top - selectionPadding - height;
      }
    }
    return {lift: Math.max(0, button.top - Math.max(limit, top)), blocked: top < limit};
  }

  function springStep(position, velocity, target, sinceLastFrame) {
    const duration = Math.min(.032, Math.max(0, sinceLastFrame)) / 4;
    for (let step = 0; step < 4; step++) {
      velocity += (360 * (target - position) - 35 * velocity) * duration;
      position += velocity * duration;
    }
    if (Math.abs(target - position) < .002 && Math.abs(velocity) < .025) return {position: target, velocity: 0};
    return {position, velocity};
  }

  // Retarget from the current position and velocity on interruption.
  function spring(paint, initial = 0) {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let position = initial;
    let velocity = 0;
    let target = initial;
    let frame;
    let previous = 0;

    function step(time) {
      const elapsed = previous ? (time - previous) / 1000 : .016;
      previous = time;
      if (reduced.matches) { position = target; velocity = 0; }
      else ({position, velocity} = springStep(position, velocity, target, elapsed));
      paint(position);
      if (position !== target || velocity) frame = requestAnimationFrame(step);
      else { frame = undefined; previous = 0; }
    }

    return (goal, immediate = false) => {
      target = goal;
      if (immediate || reduced.matches) {
        if (frame !== undefined) cancelAnimationFrame(frame);
        frame = undefined;
        previous = velocity = 0;
        position = target;
        paint(position);
      } else if (frame === undefined && position !== target) {
        frame = requestAnimationFrame(step);
      }
    };
  }

  function create(drawer, {onSelect, onCollapse, beforeAction, allowFeedback = () => true}) {
    const shell = document.createElement("aside");
    shell.className = "thalamark-shell";
    shell.dataset.hand = "left";
    const appearance = Solstice.watch(shell);
    shell.setAttribute("aria-label", "Thalamark");
    const rail = document.createElement("nav");
    rail.id = "thalamark-tools";
    rail.hidden = rail.inert = true;
    rail.className = "thalamark-rail";
    rail.setAttribute("aria-label", "Thalamark tools");
    const launch = document.createElement("button");
    launch.type = "button";
    launch.className = "thalamark-launcher";
    launch.append(icon("thalamark"));
    launch.setAttribute("aria-controls", rail.id);
    launch.setAttribute("aria-expanded", "false");
    launch.setAttribute("aria-label", "Open Thalamark tools");
    const buttons = new Map();
    let expanded = false;
    let activePanel;
    let lift = 0;

    function protectSelection(event) {
      if (!event.isTrusted) return;
      beforeAction?.();
    }

    for (const [id, name] of Object.entries(primary)) {
      if (id === "notebook") {
        const separator = document.createElement("div");
        separator.className = "thalamark-separator";
        separator.setAttribute("role", "presentation");
        rail.append(separator);
      }
      const button = document.createElement("button");
      button.type = "button";
      button.title = name;
      button.append(icon(id));
      button.setAttribute("aria-label", name);
      button.setAttribute("aria-controls", drawer.id);
      button.setAttribute("aria-expanded", "false");
      button.addEventListener("pointerdown", protectSelection);
      button.addEventListener("click", event => {
        if (!event.isTrusted) return;
        // Search can reveal a protected result: do not provide audible cues for it.
        if (id !== "search" && allowFeedback()) Solstice.feedback(event, appearance(), activePanel === id);
        onSelect(id);
      });
      buttons.set(id, button);
      rail.append(button);
    }

    drawer.classList.add("thalamark-drawer");
    drawer.inert = true;
    const track = document.createElement("div");
    track.className = "thalamark-drawer-track";
    track.hidden = true;
    const resizing = resizeHandle(shell, drawer);
    track.append(drawer, resizing.handle);
    shell.append(launch, rail, track);

    const moveRail = spring(position => {
      if (!position && !expanded) rail.hidden = true;
      rail.style.setProperty("--thalamark-rail-travel", (1 - position) * 18 + "px");
      rail.style.setProperty("--thalamark-rail-opacity", Math.max(0, Math.min(1, position)));
    });
    const moveDrawer = spring(position => {
      if (!position && !activePanel) track.hidden = true;
      track.style.setProperty("--thalamark-drawer-travel", (position - 1) * 12 + "px");
      track.style.setProperty("--thalamark-drawer-transform", position === 1 ? "none" :
        "translateX(calc(var(--thalamark-drawer-side) * var(--thalamark-drawer-travel)))");
      track.style.setProperty("--thalamark-drawer-opacity", Math.max(0, Math.min(1, position)));
    });
    moveRail(0, true);
    moveDrawer(0, true);

    function setHand(value) {
      resizing.cancel();
      shell.dataset.hand = A.validHand(value) ? value : "left";
      beforeAction?.();
    }
    let handObserved = false;
    browser.storage.local.get(A.handKey).then(items => {
      if (!handObserved) setHand(items[A.handKey]);
    }).catch(() => {});
    browser.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !Object.hasOwn(changes, A.handKey)) return;
      handObserved = true;
      setHand(changes[A.handKey].newValue);
    });

    function show(panel, immediate = false) {
      activePanel = panel;
      const reader = Boolean(panel && drawer.classList.contains("thalamark-reader"));
      for (const [id, button] of buttons) button.setAttribute("aria-expanded", String(id === panel));
      drawer.inert = !panel;
      drawer.classList.toggle("is-open", Boolean(panel));
      resizing.show(Boolean(panel) && !reader);
      if (panel) track.hidden = false;
      moveDrawer(panel ? 1 : 0, immediate);
    }

    function expand(next, immediate = false) {
      expanded = next;
      launch.setAttribute("aria-expanded", String(next));
      launch.setAttribute("aria-label", next ? "Collapse Thalamark tools" : "Open Thalamark tools");
      rail.inert = !next;
      if (next) rail.hidden = false;
      else show(null, immediate);
      moveRail(next ? 1 : 0, immediate);
    }

    function collapseFromControl() {
      expand(false);
      onCollapse();
      launch.focus({preventScroll: true});
    }

    launch.addEventListener("pointerdown", protectSelection);
    launch.addEventListener("click", event => {
      if (!event.isTrusted) return;
      if (allowFeedback()) Solstice.feedback(event, appearance(), expanded);
      if (expanded) collapseFromControl();
      else {
        expand(true);
        if (event.detail === 0) buttons.values().next().value.focus({preventScroll: true});
      }
    });
    shell.addEventListener("keydown", event => {
      if (event.isTrusted && expanded && event.key === "Escape") {
        event.preventDefault();
        collapseFromControl();
      }
    });
    rail.addEventListener("keydown", event => {
      if (!event.isTrusted) return;
      const controls = [...buttons.values()];
      const current = controls.indexOf(event.target);
      const destinations = {ArrowUp: current - 1, ArrowDown: current + 1, Home: 0, End: controls.length - 1};
      if (current >= 0 && Object.hasOwn(destinations, event.key)) {
        event.preventDefault();
        controls[(destinations[event.key] + controls.length) % controls.length].focus();
      }
    });

    function protectHandles(handles) {
      const box = launch.getBoundingClientRect();
      const base = {top: box.top + lift, bottom: box.bottom + lift, left: box.left, right: box.right};
      const limit = shell.getBoundingClientRect().top + selectionPadding;
      const result = handles.length ? selectionClearance(base, handles, limit) : {lift: 0, blocked: false};
      lift = result.lift;
      shell.style.setProperty("--thalamark-selection-lift", lift + "px");
      launch.toggleAttribute("data-selection-blocked", result.blocked);
    }

    return {shell, expand, show, protectHandles, resize: resizing.resize, get expanded() { return expanded; }};
  }

  function fit(element, resize) {
    const viewport = window.visualViewport;
    let previousWidth;
    let previousViewportWidth;
    function update(event) {
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      const top = viewport?.offsetTop ?? 0;
      const left = viewport?.offsetLeft ?? 0;
      element.style.setProperty("--thalamark-viewport-height", height + "px");
      element.style.setProperty("--thalamark-viewport-width", width + "px");
      element.style.setProperty("--thalamark-viewport-left", left + "px");
      element.style.setProperty("--thalamark-viewport-top", top + "px");
      element.style.setProperty("--thalamark-viewport-bottom", top + height + "px");
      if (event?.type === "scroll" && previousViewportWidth === width) return;
      previousViewportWidth = width;
      const style = getComputedStyle(element);
      const available = width - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
      if (available !== previousWidth) {
        previousWidth = available;
        resize(available);
      }
    }
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update, {passive: true});
    window.addEventListener("resize", update);
    update();
    return update;
  }

  return {panels, primary, styles, create, fit, icon, spring, springStep, drawerDelta, selectionClearance};
})();

if (typeof module !== "undefined") module.exports = globalThis.Activity;
