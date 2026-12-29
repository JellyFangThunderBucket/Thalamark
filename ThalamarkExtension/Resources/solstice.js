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
  function apply(root) {
    for (const [name, value] of Object.entries(tokens)) root.style.setProperty("--solstice-" + name, value);
  }
  const themeKey = "appearance:v1";
  const pixel = Object.freeze({
    structure: "#344B68", paper: "#FFF6E5", active: "#C4DCED",
    primary: "#B2C8EE", important: "#E7ACA0"
  });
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
  function feedback(event, preference, closing = false) {
    if (!event.isTrusted || preference.theme !== "pixel" || !preference.sound) return;
    try {
      const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
      if (!Audio) return;
      audio ??= new Audio();
      if (audio.state === "closed") audio = new Audio();
      // Start only from the trusted tap; no network, recordings, or hidden state.
      if (audio.state !== "running") audio.resume().catch(() => {});
      const now = audio.currentTime, oscillator = audio.createOscillator(), gain = audio.createGain();
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(closing ? 740 : 340, now);
      oscillator.frequency.exponentialRampToValueAtTime(closing ? 290 : 900, now + .065);
      gain.gain.setValueAtTime(.0001, now);
      gain.gain.exponentialRampToValueAtTime(.055, now + .009);
      gain.gain.exponentialRampToValueAtTime(.0001, now + .12);
      oscillator.connect(gain);
      gain.connect(audio.destination);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
      oscillator.start(now); oscillator.stop(now + .13);
    } catch { /* Feedback must never interfere with controls. */ }
  }
  return {tokens: Object.freeze(tokens), declarations, apply, themeKey, normalize, watch, feedback};
})();

