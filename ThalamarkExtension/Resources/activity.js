"use strict";

globalThis.Activity = (() => {
  const panels = PageTools.panels;
  const widthKey = "drawer-width:v1";
  const paths = {
    annotations: ["M6 3h9l4 4v14H6z", "M14 3v5h5", "M9 12h7m-7 4h7"],
    search: ["M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13z", "m16 16 4 4"],
    share: ["M12 16V3m-4 4 4-4 4 4", "M6 12H4v8h16v-8h-2"],
    bookmarks: ["M7 4h10v16l-5-4-5 4z"],
    reading: ["M12 6v14", "M3 5c4-2 6-1 9 1 3-2 5-3 9-1v13c-4-2-6-1-9 1-3-2-5-3-9-1z"],
    info: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 11v6m0-10v.1"],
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
      display: flex;
      height: 100%;
      box-sizing: border-box;
      background: var(--solstice-paper);
      border-inline-end: 1px solid var(--thalamark-rule);
    }
    .thalamark-shell[hidden], .thalamark-drawer[hidden] { display: none !important; }
    .thalamark-rail {
      flex: 0 0 46px;
      width: 46px;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      padding-block: 2px;
      overflow: auto;
      scrollbar-width: none;
      overscroll-behavior: contain;
      background: var(--thalamark-surface);
    }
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
    }
    .thalamark-rail button svg { display: block; width: 19px; height: 19px; }
    .thalamark-rail button[aria-expanded="true"] {
      background: var(--thalamark-active);
      box-shadow: inset 2px 0 currentColor;
    }
    @media (hover: hover) {
      .thalamark-rail button:hover { background: var(--thalamark-active); }
    }
    .thalamark-rail button:focus-visible { outline: 2px solid currentColor; outline-offset: -3px; }
    .thalamark-rail .thalamark-dismiss { margin-top: auto; }
    .thalamark-separator {
      flex: 0 0 1px;
      margin: 2px 11px;
      background: var(--thalamark-rule);
    }
    .thalamark-drawer-track { position: relative; flex: 0 0 auto; height: 100%; }
    .thalamark-drawer-track.is-reader { flex: 1 1 auto; min-inline-size: 0; }
    .thalamark-drawer {
      box-sizing: border-box;
      inline-size: 0;
      min-inline-size: 0;
      height: 100%;
      padding-inline: 0;
      overflow: hidden;
      overscroll-behavior: contain;
      color: var(--solstice-structure);
      background: var(--solstice-paper);
      opacity: 0;
      pointer-events: none;
      transition: inline-size 190ms cubic-bezier(.2,.8,.2,1), opacity 140ms ease;
    }
    .thalamark-drawer.is-open {
      inline-size: var(--thalamark-drawer-width, 38vw);
      overflow: auto;
      opacity: 1;
      pointer-events: auto;
      box-shadow: inset 1px 0 var(--thalamark-rule);
    }
    .thalamark-drawer.is-open.drawer-body { padding-inline: 8px; }
    .thalamark-drawer.is-open.thalamark-reader { inline-size: 100%; }
    .thalamark-drawer-track.is-resizing .thalamark-drawer { transition: none; }
    .thalamark-resize {
      position: absolute;
      z-index: 1;
      inset-inline-end: -28px;
      top: calc(50% - 24px);
      width: 44px;
      height: 48px;
      cursor: ew-resize;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
    }
    .thalamark-resize[hidden] { display: none; }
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
    @media (prefers-reduced-motion: reduce) {
      .thalamark-drawer { transition: none; }
    }
    @media (prefers-contrast: more) {
      :host, .thalamark-shell { --thalamark-rule: var(--solstice-structure); }
      .thalamark-rail button[aria-expanded="true"] { outline: 1px solid currentColor; outline-offset: -3px; }
    }
  `;

  function icon(name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.6");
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

  function resizeHandle(shell, track, drawer) {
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
      track.classList.remove("is-resizing");
      if (commit && width !== startWidth) save();
      else paint();
    }

    handle.addEventListener("pointerdown", event => {
      if (!event.isTrusted || !event.isPrimary || event.button !== 0 || drag || min === max) return;
      event.preventDefault();
      handle.setPointerCapture(event.pointerId);
      drag = {id: event.pointerId, x: event.clientX, startWidth: width};
      track.classList.add("is-resizing");
    });
    handle.addEventListener("pointermove", event => {
      if (!event.isTrusted || event.pointerId !== drag?.id) return;
      paint(drag.startWidth + event.clientX - drag.x);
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
      const target = {ArrowLeft: width - 16, ArrowRight: width + 16, Home: min, End: max};
      if (!Object.hasOwn(target, event.key)) return;
      event.preventDefault();
      const previous = width;
      paint(target[event.key]);
      if (width !== previous) save();
    });
    return {
      handle,
      resize(viewportWidth) {
        available = viewportWidth;
        max = Math.max(0, Math.floor(available - 46 - Math.max(54, available * .16)));
        min = Math.min(128, max);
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

  function create(drawer, {onSelect, onDismiss}) {
    const shell = document.createElement("aside");
    shell.className = "thalamark-shell";
    shell.setAttribute("aria-label", "Thalamark");
    const rail = document.createElement("nav");
    rail.className = "thalamark-rail";
    rail.setAttribute("aria-label", "Thalamark tools");
    const buttons = new Map();
    for (const [id, name] of Object.entries(panels)) {
      if (id === "share" || id === "settings") {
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
      button.addEventListener("click", event => { if (event.isTrusted) onSelect(id); });
      buttons.set(id, button);
      rail.append(button);
    }
    const dismiss = document.createElement("button");
    dismiss.type = "button";
    dismiss.className = "thalamark-dismiss";
    dismiss.append(icon("dismiss"));
    dismiss.title = "Hide Thalamark";
    dismiss.setAttribute("aria-label", dismiss.title);
    dismiss.addEventListener("click", event => { if (event.isTrusted) onDismiss(); });
    rail.append(dismiss);
    rail.addEventListener("keydown", event => {
      if (!event.isTrusted) return;
      const controls = [...buttons.values(), dismiss];
      const current = controls.indexOf(event.target);
      const destinations = {ArrowUp: current - 1, ArrowDown: current + 1, Home: 0, End: controls.length - 1};
      if (current >= 0 && Object.hasOwn(destinations, event.key)) {
        event.preventDefault();
        controls[(destinations[event.key] + controls.length) % controls.length].focus();
      }
    });
    drawer.classList.add("thalamark-drawer");
    drawer.inert = true;
    const track = document.createElement("div");
    track.className = "thalamark-drawer-track";
    const resizing = resizeHandle(shell, track, drawer);
    track.append(drawer, resizing.handle);
    shell.append(rail, track);
    return {
      shell,
      resize: resizing.resize,
      show(panel) {
        const reader = Boolean(panel && drawer.classList.contains("thalamark-reader"));
        for (const [id, button] of buttons) button.setAttribute("aria-expanded", String(id === panel));
        drawer.inert = !panel;
        drawer.classList.toggle("is-open", Boolean(panel));
        track.classList.toggle("is-reader", reader);
        resizing.show(Boolean(panel) && !reader);
      },
      focus(panel) { buttons.get(panel)?.focus(); }
    };
  }

  function fit(element, resize) {
    const viewport = window.visualViewport;
    let previousWidth;
    function update() {
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      const top = viewport?.offsetTop ?? 0;
      const left = viewport?.offsetLeft ?? 0;
      element.style.setProperty("--thalamark-viewport-height", height + "px");
      element.style.setProperty("--thalamark-viewport-width", width + "px");
      element.style.setProperty("--thalamark-viewport-left", left + "px");
      element.style.setProperty("--thalamark-viewport-top", top + "px");
      element.style.setProperty("--thalamark-viewport-bottom", top + height + "px");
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

  return {panels, styles, create, fit, icon};
})();
