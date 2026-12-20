"use strict";

(() => {
  if (window !== window.top) return;
  Solstice.apply(document.documentElement);
  const root = document.getElementById("workspace");
  const [route, value] = location.hash.slice(1).split("/");
  const source = Object.hasOwn(Activity.panels, route) && /^\d+$/.test(value ?? "") ? Number(value) : undefined;
  const request = ThalamarkUI.client(source);
  const drawer = document.createElement("main");
  drawer.id = "thalamark-drawer";
  drawer.className = "drawer-body";
  const activity = Activity.create(drawer, {onSelect: select, onDismiss: dismiss});
  const navigation = PrivateNavigation.create(root);
  Activity.styles(document);
  Activity.fit(root, activity.resize);
  const reopen = ThalamarkUI.button("Show Thalamark", () => {
    activity.shell.hidden = false;
    reopen.hidden = true;
    activity.focus("search");
  });
  reopen.hidden = true;
  root.append(activity.shell, reopen);
  let current;
  let dispose;
  let viewRevision = 0;
  let archiveModules;

  function loadArchive() {
    if (!archiveModules) {
      archiveModules = (async () => {
        for (const file of ["vault-crypto.js", "vault-db.js", "vault-catalog.js", "vault.js", "archive-images.js", "archive-ui.js"]) {
          await new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.src = browser.runtime.getURL(file);
            script.onload = resolve;
            script.onerror = reject;
            document.head.append(script);
          });
        }
      })().catch(error => {
        archiveModules = undefined;
        throw error;
      });
    }
    return archiveModules;
  }

  function show(panel, notice) {
    const revision = ++viewRevision;
    dispose?.();
    dispose = undefined;
    navigation.remove();
    drawer.replaceChildren();
    current = panel;
    drawer.scrollTop = 0;
    drawer.classList.toggle("thalamark-reader", panel === "reading");
    activity.show(panel === "archive" ? "search" : panel);
    if (panel === "archive") {
      drawer.append(ThalamarkUI.element("p", "Opening Archive…"));
      loadArchive().then(() => {
        if (revision !== viewRevision) return;
        if (document.visibilityState === "hidden") {
          show("search");
          return;
        }
        dispose = ArchiveUI.mount(drawer, {
          surface: root, navigation, onPrompt: visible => activity.show(visible ? "search" : null),
          onClose: message => show("search", message)
        });
      }, () => {
        if (revision === viewRevision) show("search", "The Archive could not be opened.");
      });
    } else if (panel) {
      dispose = ThalamarkUI.mount(drawer, panel, {
        request, embedded: false, notice, openArchive: () => show("archive")
      });
    }
  }

  function select(panel) {
    show(current === panel || (current === "archive" && panel === "search") ? null : panel);
  }

  function dismiss() {
    show(null);
    activity.shell.hidden = true;
    reopen.hidden = false;
    reopen.focus();
  }

  if (route === "open") {
    // The address is a one-time navigation receipt. Archive authentication is separate.
    request("ui.consumeArchive", {launch: value}).then(() => {
      if (!current && !activity.shell.hidden) show("archive");
    }, () => {
      if (!current && !activity.shell.hidden) show("search");
    }).finally(() => {
      history.replaceState(null, "", "#search");
    });
  } else {
    show(Object.hasOwn(Activity.panels, route) ? route : "search");
  }
})();
