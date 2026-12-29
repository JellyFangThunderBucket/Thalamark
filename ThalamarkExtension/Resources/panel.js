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
  Solstice.watch(document.documentElement);
  ThalamarkUI.mount(root, panel, {embedded: true, request});
  document.addEventListener("keydown", event => {
    if (!event.isTrusted || event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
    request("ui.closeDrawer").catch(() => {});
  });
})();

