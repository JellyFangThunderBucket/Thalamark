"use strict";

globalThis.Solstice = (() => {
  const tokens = {
    structure: "#392F5A",
    paper: "#FFF8F0",
    active: "#9DD9D2",
    primary: "#F4D06F",
    important: "#FF8811"
  };
  const declarations = Object.entries(tokens).map(([name, value]) => "--solstice-" + name + ": " + value + ";").join(" ");
  const themeKey = "appearance:v1";
  const pixel = Object.freeze({
    structure: "#344B68", paper: "#FFF6E5", active: "#C4DCED",
    primary: "#B2C8EE", important: "#E7ACA0"
  });
  const clickControls = "button, summary, input[type=radio], input[type=checkbox], a.download";

  function normalize(value) {
    return {theme: value?.theme === "pixel" ? "pixel" : "solstice", sound: value?.sound === true};
  }
  function watch(root) {
    let preference = normalize();
    let observed = false;
    function update(value) {
      preference = normalize(value);
      root.dataset.theme = preference.theme;
      for (const [name, color] of Object.entries(preference.theme === "pixel" ? pixel : tokens)) {
        root.style.setProperty("--solstice-" + name, color);
      }
    }
    update();
    browser.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !Object.hasOwn(changes, themeKey)) return;
      observed = true;
      update(changes[themeKey].newValue);
    });
    browser.storage.local.get(themeKey).then(items => {
      if (!observed) update(items[themeKey]);
    }).catch(() => {});
    return () => preference;
  }

  let audio;
  let lastClick = -Infinity;

  function playClick(context, closing) {
    const start = context.currentTime;
    const oscillator = context.createOscillator();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    oscillator.type = "square";
    oscillator.frequency.setValueAtTime(closing ? 630 : 410, start);
    oscillator.frequency.setValueAtTime(closing ? 390 : 590, start + .017);
    filter.type = "lowpass";
    filter.frequency.value = 1700;
    gain.gain.setValueAtTime(.0001, start);
    gain.gain.exponentialRampToValueAtTime(.046, start + .004);
    gain.gain.exponentialRampToValueAtTime(.0001, start + .065);
    oscillator.connect(filter);
    filter.connect(gain);
    gain.connect(context.destination);
    oscillator.onended = () => {
      oscillator.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
    oscillator.start(start);
    oscillator.stop(start + .068);
  }

  function feedback(event, preference, closing = false) {
    if (!event.isTrusted || preference.theme !== "pixel" || !preference.sound) return;
    const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    const pressed = performance.now();
    if (!Audio || pressed - lastClick < 40) return;
    try {
      if (!audio || audio.state === "closed") audio = new Audio();
      const context = audio;
      lastClick = pressed;
      if (context.state === "running") playClick(context, closing);
      else context.resume().then(() => {
        // A suspended context can resume later. Drop stale clicks instead of queuing them.
        if (audio === context && context.state === "running" && performance.now() - pressed < 180) playClick(context, closing);
      }).catch(() => {});
    } catch { /* Feedback must never interfere with controls. */ }
  }

  function bindFeedback(surface, preference, allowed = () => true) {
    function activate(event, selector) {
      if (!event.isTrusted || !allowed()) return;
      const control = event.target?.closest?.(selector);
      if (!control || !surface.contains(control) || control.matches(":disabled, [aria-disabled=true]") || control.closest("[data-quiet]")) return;
      feedback(event, preference());
    }
    surface.addEventListener("click", event => activate(event, clickControls), true);
    surface.addEventListener("change", event => activate(event, "select"), true);
  }

  globalThis.addEventListener?.("pagehide", () => {
    const context = audio;
    audio = undefined;
    if (context && context.state !== "closed") context.close().catch(() => {});
  });

  return {tokens: Object.freeze(tokens), declarations, themeKey, normalize, watch, feedback, bindFeedback};
})();
