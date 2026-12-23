"use strict";

(() => {
  Solstice.apply(document.documentElement);
  const root = document.getElementById("panel");
  if (window === window.top) {
    root.textContent = "Open Thalamark from Safari’s extension menu.";
    return;
  }
  const [panel, token, rawSource] = location.hash.slice(1).split("/");
  if (!Object.hasOwn(PageTools.panels, panel) || !/^[0-9a-f]{32}$/.test(token ?? "") ||
      !/^\d+$/.test(rawSource ?? "") || !globalThis.browser?.runtime?.sendMessage) return;
  const request = ThalamarkUI.client(Number(rawSource), token);
  ThalamarkUI.mount(root, panel, {embedded: true, request});
  // Measure the content itself, since the iframe viewport also changes during resizing.
  let measuredHeight = 0;
  let sentHeight = 0;
  let reporting = false;
  const resize = new ResizeObserver(async () => {
    measuredHeight = Math.ceil(root.getBoundingClientRect().height);
    if (reporting) return;
    reporting = true;
    while (measuredHeight > 0 && measuredHeight !== sentHeight) {
      sentHeight = measuredHeight;
      await request("ui.resizeDrawer", {height: sentHeight}).catch(() => {});
    }
    reporting = false;
  });
  resize.observe(root);
  window.addEventListener("pagehide", () => resize.disconnect(), {once: true});
  document.addEventListener("keydown", event => {
    if (!event.isTrusted || event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
    request("ui.closeDrawer").catch(() => {});
  });
})();
