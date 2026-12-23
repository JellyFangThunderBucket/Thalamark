"use strict";

globalThis.PrivateNavigation = (() => {
  const compactWidth = 238;
  const panelWidth = 368;
  const gap = 7;

  function placement(available, anchor, widths) {
    const total = widths.reduce((sum, width) => sum + width, 0) + gap * (widths.length - 1);
    const compact = widths.length > 1 && total > available;
    const width = Math.min(available, compact ? widths.at(-1) : total);
    return {compact, width, left: Math.max(0, Math.min(anchor, available - width))};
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

  function rise(node, distance) {
    const spring = Activity.spring(position => {
      node.style.setProperty("--glass-travel", (1 - position) * distance + "px");
      node.style.setProperty("--glass-opacity", Math.max(0, Math.min(1, position)));
    });
    spring(0, true);
    spring(1);
    return () => spring(0, true);
  }

  // The workspace calls show only after real Archive authentication.
  function create(root) {
    const U = ThalamarkUI;
    const buttons = new Map();
    let stack = [];
    let owner;
    let layer;
    let bar;
    let cascade;
    let listeners;
    let observer;
    let stopBar;

    function layout() {
      if (!layer || !stack.length) return;
      const bounds = layer.getBoundingClientRect();
      if (!bounds.width) return;
      const anchor = buttons.get(owner).getBoundingClientRect().left - bounds.left;
      const {compact, width, left} = placement(bounds.width, anchor, stack.map(entry => entry.width));
      cascade.style.inlineSize = width + "px";
      cascade.style.left = left + "px";
      for (const [index, entry] of stack.entries()) {
        entry.node.hidden = compact && index !== stack.length - 1;
        entry.node.style.inlineSize = compact || stack.length === 1 ? width + "px" : entry.width + "px";
      }
    }

    function closeFrom(index) {
      for (const entry of stack.splice(index).reverse()) {
        entry.trigger?.setAttribute("aria-expanded", "false");
        entry.node.remove();
        entry.cleanup?.();
        for (const field of entry.node.querySelectorAll("input, textarea")) field.value = "";
        entry.node.replaceChildren();
        entry.stop();
      }
    }

    function closeMenu() {
      if (!owner) return;
      buttons.get(owner)?.setAttribute("aria-expanded", "false");
      closeFrom(0);
      owner = undefined;
      cascade.hidden = true;
    }

    function back() {
      const parent = stack.at(-1)?.trigger;
      if (stack.length <= 1) {
        const button = buttons.get(owner);
        closeMenu();
        button?.focus({preventScroll: true});
      } else {
        closeFrom(stack.length - 1);
        layout();
        parent?.focus({preventScroll: true});
      }
    }

    function outside(event) {
      if (owner && !root.querySelector("dialog[open]") &&
          !bar.contains(event.target) && !cascade.contains(event.target)) closeMenu();
    }

    function keyboard(event) {
      if (!event.isTrusted || root.querySelector("dialog[open]")) return;
      if (bar.contains(event.target)) {
        const controls = [...buttons.values()];
        const index = controls.indexOf(event.target);
        const byKey = {ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: controls.length - 1};
        if (index >= 0 && Object.hasOwn(byKey, event.key)) {
          controls[(byKey[event.key] + controls.length) % controls.length].focus();
          event.preventDefault();
          return;
        }
      }
      if (!owner) return;
      if (event.key === "Escape") {
        event.preventDefault();
        back();
        return;
      }
      if (!["ArrowUp", "ArrowDown"].includes(event.key)) return;
      const menu = event.target.closest(".private-menu");
      if (!menu) return;
      const rows = [...menu.querySelectorAll(".private-row:not(:disabled)")];
      const index = rows.indexOf(event.target);
      if (index < 0 || !rows.length) return;
      event.preventDefault();
      const offset = event.key === "ArrowDown" ? 1 : -1;
      rows[(index + offset + rows.length) % rows.length].focus();
    }

    function remove() {
      if (!layer) return;
      closeMenu();
      listeners.abort();
      observer.disconnect();
      layer.remove();
      stopBar();
      root.classList.remove("has-private-navigation");
      delete document.documentElement.dataset.appearance;
      layer = undefined;
      buttons.clear();
    }

    function show(commands) {
      if (layer || document.visibilityState === "hidden") return;
      layer = U.element("div");
      layer.className = "private-layer";
      bar = U.element("nav");
      bar.className = "private-navigation";
      bar.setAttribute("aria-label", "Private workspace");
      cascade = U.element("div");
      cascade.className = "private-cascade";
      cascade.hidden = true;
      for (const {name, icon, action, menu} of commands) {
        const button = U.button(name, event => {
          if (menu && name === owner) closeMenu();
          else action(event);
        });
        button.replaceChildren(Activity.icon(icon), U.element("span", name));
        if (menu) button.setAttribute("aria-expanded", "false");
        buttons.set(name, button);
        bar.append(button);
      }
      layer.append(bar, cascade);
      root.append(layer);
      document.documentElement.dataset.appearance = "archive";
      root.classList.add("has-private-navigation");
      stopBar = rise(bar, 14);
      listeners = new AbortController();
      document.addEventListener("pointerdown", outside, {signal: listeners.signal});
      document.addEventListener("keydown", keyboard, {signal: listeners.signal});
      observer = new ResizeObserver(layout);
      observer.observe(layer);
    }

    function push(title, content, {wide = false, menu = !wide, trigger, cleanup, focus = true} = {}) {
      if (!layer || !owner) return;
      const parent = trigger ? stack.findIndex(entry => entry.node.contains(trigger)) : -1;
      if (parent >= 0) closeFrom(parent + 1);
      const node = U.element("section");
      node.className = "private-panel" + (menu ? " private-menu" : "");
      node.setAttribute("aria-label", title);
      const header = U.element("header");
      const previous = U.button(stack.length ? "Back" : "Close menu", back);
      previous.className = "private-back";
      previous.replaceChildren(Activity.icon(stack.length ? "dismiss" : "close"));
      previous.title = stack.length ? "Back" : "Close menu";
      previous.setAttribute("aria-label", previous.title);
      header.append(previous, U.element("h2", title));
      node.append(header, content);
      cascade.append(node);
      cascade.hidden = false;
      stack.push({node, width: wide ? panelWidth : compactWidth, trigger, cleanup, stop: rise(node, 9)});
      trigger?.setAttribute("aria-expanded", "true");
      layout();
      if (focus) {
        const first = content.querySelector("button, input, a") ?? previous;
        if (!first.matches("input[type=password],input[type=text]")) first.focus({preventScroll: true});
        else {
          node.tabIndex = -1;
          node.focus({preventScroll: true});
        }
      }
    }

    function open(name, title, content, options) {
      if (!layer || !buttons.has(name)) return;
      closeMenu();
      owner = name;
      buttons.get(name).setAttribute("aria-expanded", "true");
      push(title, content, options);
    }

    return {show, open, push, remove, back};
  }

  return {create, row, placement};
})();

if (typeof module !== "undefined") module.exports = globalThis.PrivateNavigation;
