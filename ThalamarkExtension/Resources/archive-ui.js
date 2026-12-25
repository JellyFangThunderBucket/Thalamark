"use strict";

globalThis.ArchiveUI = (() => {
  const U = ThalamarkUI;
  const T = ArchiveCatalog;
  const row = PrivateNavigation.row;
  const sizes = ["B", "KB", "MB", "GB"];
  const sizeFormat = new Intl.NumberFormat(undefined, {maximumFractionDigits: 1});
  const dateFormat = new Intl.DateTimeFormat(undefined, {month: "short", day: "numeric"});
  const textPreviewLimit = 128 * 1024;
  const pickerWindow = 120_000;
  const downloadWindow = 30_000;

  function textPreview(bytes) {
    const encoding = bytes[0] === 0xFF && bytes[1] === 0xFE ? "utf-16le" :
      bytes[0] === 0xFE && bytes[1] === 0xFF ? "utf-16be" : "utf-8";
    const truncated = bytes.length > textPreviewLimit;
    try {
      const text = new TextDecoder(encoding, {fatal: true}).decode(bytes.subarray(0, textPreviewLimit), {stream: truncated});
      if (text.includes("\0")) throw new Error();
      return {text, truncated};
    } catch {
      throw new Error("This file could not be previewed as UTF-8 or UTF-16 text.");
    }
  }

  function fileSize(bytes) {
    let unit = 0;
    while (bytes >= 1000 && unit < sizes.length - 1) {
      bytes /= 1000;
      unit++;
    }
    return sizeFormat.format(bytes) + " " + sizes[unit];
  }

  function formatDate(iso) {
    const parsed = Date.parse(iso);
    return Number.isFinite(parsed) ? dateFormat.format(parsed) : "";
  }

  function filename(name) {
    const clean = name.replace(/[\/\\:\u0000-\u001f\u007f]/g, "_").trim();
    return clean && !clean.startsWith(".") ? clean : "Archive file";
  }

  function fileKind(mime) {
    if (ArchiveImages.supports(mime)) return {kind: "image", icon: "photo"};
    if (mime.startsWith("text/")) return {kind: "text", icon: "annotations"};
    return {kind: "file", icon: "file"};
  }

  function mount(root, {surface, navigation, onPrompt, onClose}) {
    const title = U.element("h1", "Archive");
    root.replaceChildren(title);
    if (window !== window.top || !globalThis.crypto?.subtle || !globalThis.indexedDB) {
      root.append(U.element("p", "Open the Archive in its own Thalamark tab in Safari."));
      return () => {};
    }
    if (browser.extension?.inIncognitoContext) {
      root.append(U.element("p", "Open the Archive in a regular Safari tab for persistent storage."));
      return () => {};
    }
    const vault = new ArchiveVault.Vault(new VaultDatabase.Database());
    const report = U.status();
    const view = U.element("div");
    const pickerHost = U.element("div");
    pickerHost.hidden = true;
    surface.append(pickerHost);
    root.append(report, view);
    const listeners = new AbortController();
    const pickers = new Map();
    let exists;
    let picking = false;
    let pickerFolder = null;
    let pending;
    let pendingTimer;
    let generation = 0;
    let timer;
    let running;
    let thumbnailRead;
    let disposed = false;
    let cancelRename;
    let closePreview;
    let folderID = null;
    let thumbnailView = false;
    let activeFilter = "all"; // all | images | text | recent
    let searchQuery = "";
    let searchLimit = 40;

    for (const kind of ["file", "photo", "transfer"]) {
      const picker = U.input("file");
      if (kind === "photo") picker.accept = "image/*,video/*";
      // A Safari system picker may temporarily hide the tab and lock the Archive.
      picker.addEventListener("cancel", () => {
        picking = false;
        pickerFolder = null;
        if (!vault.unlocked) lock();
      });
      picker.addEventListener("change", () => {
        picking = false;
        const file = picker.files?.[0];
        picker.value = "";
        clearPending();
        if (file && !disposed) {
          pending = {file, kind, folderID: pickerFolder, until: Date.now() + pickerWindow};
          pendingTimer = setTimeout(clearPending, pickerWindow);
        }
        pickerFolder = null;
        if (!file || disposed) return;
        if (vault.unlocked) {
          if (kind === "transfer") showPendingImport();
          else importPending(undefined, showPendingImport());
        } else {
          renderLocked();
        }
      });
      pickers.set(kind, picker);
      pickerHost.append(picker);
    }

    function clearPending() {
      clearTimeout(pendingTimer);
      pending = undefined;
    }

    function lock(message = "Archive locked.", keepPicker = false) {
      generation++;
      vault.lock();
      closePreview?.();
      cancelRename?.();
      clearPending();
      if (!keepPicker) pickerFolder = null;
      for (const input of root.querySelectorAll('input[type="password"]')) input.value = "";
      folderID = null;
      thumbnailView = false;
      activeFilter = "all";
      searchQuery = "";
      searchLimit = 40;
      clearTimeout(timer);
      timer = undefined;
      navigation.remove();
      if (!disposed && keepPicker) {
        renderLocked();
        report.textContent = message;
      } else if (!disposed) {
        onClose(message);
      }
    }

    function activity(event) {
      if (!event.isTrusted || timer === undefined) return;
      if (!vault.touch()) lock();
      else resetTimer();
    }

    function resetTimer() {
      clearTimeout(timer);
      const remaining = vault.remaining;
      if (!remaining) {
        lock("Archive locked after inactivity.");
        return;
      }
      timer = setTimeout(resetTimer, remaining);
    }

    function act(task, notes = report) {
      if (running || disposed) return;
      const start = generation;
      const wasUnlocked = vault.unlocked;
      if (notes) notes.textContent = "";
      running = Promise.resolve(thumbnailRead).then(() => {
        if (!disposed && start === generation) return task(start);
      }).then(message => {
        if (!disposed && start === generation && notes) notes.textContent = message ?? "";
      }, error => {
        if (!disposed && start === generation) {
          const message = error?.message || "The Archive could not complete this action.";
          if (!vault.unlocked && wasUnlocked) lock(message);
          else if (notes) notes.textContent = message;
        }
      }).finally(() => { running = undefined; });
      return running;
    }

    async function readThumbnail(file, signal) {
      // Give file actions priority and serialize vault reads with catalog changes.
      while (running || thumbnailRead) await (running ?? thumbnailRead);
      if (signal.aborted || !vault.unlocked) return;
      const start = generation;
      const read = vault.withFile(file.id, bytes => {
        if (!signal.aborted && start === generation) return new Blob([bytes], {type: file.mime});
      });
      thumbnailRead = read.then(() => {}, () => {});
      try {
        return await read;
      } catch (error) {
        if (!disposed && start === generation && !vault.unlocked) lock(error.message);
      } finally {
        thumbnailRead = undefined;
      }
    }

    function password(mode = "current-password") {
      const input = U.input("password", 1024);
      input.autocomplete = mode;
      input.spellcheck = false;
      input.required = true;
      input.enterKeyHint = "go";
      return input;
    }

    function form(buttonLabel, fields, action) {
      const node = U.element("form");
      const submit = U.element("button", buttonLabel);
      submit.type = "submit";
      node.append(...fields, submit);
      node.addEventListener("submit", event => {
        event.preventDefault();
        if (event.isTrusted) action();
      });
      return node;
    }

    // Untouched Solstice unlock/create prompt before entering the Archive console.
    function renderLocked() {
      navigation.remove();
      onPrompt(true);
      if (!view.isConnected) root.replaceChildren(title, report, view);
      view.replaceChildren();
      if (exists === undefined) return;
      const pass = password(exists ? "current-password" : "new-password");
      const confirm = exists ? null : password("new-password");
      const fields = [U.label("Passphrase", pass)];
      if (confirm) fields.push(U.label("Confirm passphrase", confirm));
      view.append(U.element("p", exists ? "Archive locked." :
        "Choose a strong, unique passphrase of at least 16 characters. A forgotten passphrase cannot be reset."));
      if (pending && pending.until >= Date.now()) view.append(U.element("p", "Unlock to finish the file import."));
      view.append(form(exists ? "Unlock" : "Create Archive", fields, () => {
        let phrase = pass.value;
        const matches = !confirm || phrase === confirm.value;
        pass.value = "";
        if (confirm) confirm.value = "";
        if (!matches) {
          phrase = "";
          report.textContent = "The passphrases do not match.";
          return;
        }
        act(async start => {
          const opening = vault.unlock(phrase, !exists);
          phrase = "";
          await opening;
          exists = true;
          if (start !== generation || document.visibilityState === "hidden") {
            lock();
            return;
          }
          resetTimer();
          view.replaceChildren();
          root.replaceChildren();
          onPrompt(false);
          navigation.show({
            title: "Archive",
            onOpenDrawer: () => navigation.openDrawer(rootDrawerMenu()),
            onSearchChange: value => {
              searchQuery = value;
              searchLimit = 40;
              renderCanvas();
            },
            onSearchClose: () => {
              searchQuery = "";
              searchLimit = 40;
              renderCanvas();
            },
            dotItems: () => [
              {label: "New folder", icon: "new-folder", action: (_, trigger) => editFolder(null, trigger)},
              {label: "Discovery name", icon: "search", action: (_, trigger) => showDiscoveryName(trigger)},
              {label: "Inactivity lock", icon: "clock", detail: vault.lockAfter / 1000 + "s", action: (_, trigger) => showInactivityLock(trigger)},
              {label: "Privacy and security", icon: "info", action: (_, trigger) => showPrivacySecurity(trigger)},
              {divider: true},
              {label: "Lock Archive", icon: "lock", important: true, action: () => lock()},
              {label: "Close", icon: "close", action: () => lock("Archive closed.")}
            ]
          });
          renderCanvas();
          if (pending) showPendingImport();
        });
      }));
    }

    function tool(label, icon, action) {
      const button = U.button(label, action);
      button.replaceChildren(Activity.icon(icon));
      button.setAttribute("aria-label", label);
      button.title = label;
      return button;
    }

    function rootDrawerMenu() {
      const folder = vault.folders.find(entry => entry.id === folderID);
      const rows = [
        {label: "Files", icon: "file", submenu: true, action: () => navigation.pushDrawer(filesDrawerMenu(folder))},
        {label: "Folders", icon: "folder", submenu: true, action: () => navigation.pushDrawer(foldersDrawerMenu())},
        {label: "Import", icon: "import", submenu: true, action: () => navigation.pushDrawer(importDrawerMenu())},
        {label: "Search", icon: "search", action: () => {
          navigation.closeDrawer(false);
          navigation.openSearch();
        }}
      ];
      return {
        title: "Archive",
        sections: [
          {rows},
          {
            divider: true,
            label: "Views",
            rows: [
              {label: "All files", icon: "list", active: activeFilter === "all" && !searchQuery.trim(), action: () => selectFilter("all")},
              {label: "Recent imports", icon: "clock", active: activeFilter === "recent", action: () => selectFilter("recent")},
              {label: "Images", icon: "photo", active: activeFilter === "images", action: () => selectFilter("images")},
              {label: "Text files", icon: "annotations", active: activeFilter === "text", action: () => selectFilter("text")}
            ]
          }
        ]
      };
    }

    function filesDrawerMenu(folder) {
      const rows = [
        {label: "List view", icon: "list", active: !thumbnailView, action: () => setView(false)},
        {label: "Thumbnail view", icon: "grid", active: thumbnailView, action: () => setView(true)},
        {label: "Top level", icon: "folder", action: () => openFolder(null)}
      ];
      const actions = [
        {label: "New folder", icon: "new-folder", action: () => {
          navigation.closeDrawer(false);
          editFolder(null);
        }},
        {label: "Search Archive", icon: "search", action: () => {
          navigation.closeDrawer(false);
          navigation.openSearch();
        }}
      ];
      if (folder) {
        actions.splice(1, 0, {label: "Folder settings", icon: "settings", submenu: true, action: () => {
          navigation.closeDrawer(false);
          folderSettings(folder);
        }});
      }
      return {
        title: "Files",
        sections: [
          {label: "Display", rows},
          {divider: true, label: "Actions", rows: actions}
        ]
      };
    }

    function foldersDrawerMenu() {
      const folders = vault.folders;
      const folderMap = new Map(folders.map(entry => [entry.id, entry]));
      const items = vault.items;
      const rows = [
        {label: "Files (top level)", icon: "folder", sub: items.filter(f => !f.folderID).length + " files",
          active: folderID === null && activeFilter === "all", action: () => openFolder(null)}
      ];
      for (const folder of folders) {
        const path = T.folderPath(folder.parentID, folderMap);
        rows.push({
          label: folder.name,
          icon: "folder",
          sub: path || "Top level",
          active: folderID === folder.id && activeFilter === "all",
          action: () => openFolder(folder.id)
        });
      }
      return {
        title: "Folders",
        sections: [
          {label: "Locations", rows},
          {divider: true, rows: [{label: "New folder", icon: "new-folder", action: () => {
            navigation.closeDrawer(false);
            editFolder(null);
          }}]}
        ]
      };
    }

    function importDrawerMenu() {
      const destination = vault.folders.find(entry => entry.id === folderID);
      return {
        title: "Import",
        sections: [
          {
            label: destination ? "Import into " + destination.name : "Import source",
            rows: [
              {label: "Import from Files", icon: "file", sub: "Up to 25 MiB per file", action: () => { navigation.closeDrawer(false); choose("file"); }},
              {label: "Import from Photos", icon: "photo", sub: "Images & videos (25 MiB max)", action: () => { navigation.closeDrawer(false); choose("photo"); }}
            ]
          },
          {
            divider: true,
            label: "Migration",
            rows: [
              {label: "Import native transfer", icon: "import", sub: "v0.2 encrypted export", action: () => { navigation.closeDrawer(false); choose("transfer"); }}
            ]
          }
        ]
      };
    }

    function setView(value) {
      if (thumbnailView === value) {
        navigation.closeDrawer(false);
        return;
      }
      thumbnailView = value;
      navigation.closeDrawer(false);
      renderCanvas();
    }

    function openFolder(id) {
      folderID = id;
      activeFilter = "all";
      navigation.closeDrawer(false);
      navigation.closeSearch(false);
      searchQuery = "";
      searchLimit = 40;
      renderCanvas();
    }

    function selectFilter(filter) {
      activeFilter = filter;
      navigation.closeDrawer(false);
      navigation.closeSearch(false);
      searchQuery = "";
      searchLimit = 40;
      renderCanvas();
    }

    function showFiles(message) {
      navigation.closeSheets(false);
      navigation.closeDrawer(false);
      renderCanvas();
      if (message) navigation.toast(message);
    }

    function buildBreadcrumbs(folder, folderMap) {
      const nav = U.element("nav");
      nav.className = "archive-breadcrumbs";
      nav.setAttribute("aria-label", "Folder path");
      if (searchQuery.trim()) {
        const label = U.element("span", "Searching all folders");
        label.className = "archive-crumb-current";
        nav.append(label);
        return nav;
      }
      if (activeFilter !== "all") {
        const label = U.element("span", {images: "Filter · Images", text: "Filter · Text files", recent: "Sort · Most recent"}[activeFilter]);
        label.className = "archive-crumb-current";
        nav.append(label);
        return nav;
      }
      const chain = [];
      for (let cursor = folder; cursor; cursor = folderMap.get(cursor.parentID)) chain.unshift(cursor);
      const top = U.button("Files", () => openFolder(null));
      top.className = chain.length ? "archive-crumb" : "archive-crumb-current";
      if (!chain.length) {
        const span = U.element("span", "Files / Top level");
        span.className = "archive-crumb-current";
        nav.append(span);
        return nav;
      }
      nav.append(top);
      for (const [index, entry] of chain.entries()) {
        const sep = U.element("span", "/");
        sep.setAttribute("aria-hidden", "true");
        nav.append(sep);
        if (index === chain.length - 1) {
          const current = U.element("span", entry.name);
          current.className = "archive-crumb-current";
          nav.append(current);
        } else {
          const link = U.button(entry.name, () => openFolder(entry.id));
          link.className = "archive-crumb";
          nav.append(link);
        }
      }
      return nav;
    }

    function renderCanvas() {
      if (!vault.unlocked) return;
      const container = U.element("div");
      container.className = "private-main-inner";
      const folders = vault.folders;
      const folderMap = new Map(folders.map(entry => [entry.id, entry]));
      const folder = folderID ? folderMap.get(folderID) : undefined;
      if (folderID && !folder) folderID = null;

      const query = searchQuery.trim();
      const fold = value => value.normalize("NFKC").toLowerCase();
      let subfolders = [];
      let files = [];

      if (query) {
        const terms = fold(query).split(/\s+/u).filter(Boolean);
        subfolders = folders.filter(entry => {
          const haystack = fold([entry.name, T.folderPath(entry.parentID, folderMap)].join(" "));
          return terms.every(term => haystack.includes(term));
        });
        files = vault.items.filter(file => {
          const haystack = fold([file.name, T.folderPath(file.folderID, folderMap), file.mime].join(" "));
          return terms.every(term => haystack.includes(term));
        });
      } else if (activeFilter === "images") {
        files = vault.items.filter(file => ArchiveImages.supports(file.mime));
      } else if (activeFilter === "text") {
        files = vault.items.filter(file => file.mime.startsWith("text/"));
      } else if (activeFilter === "recent") {
        files = [...vault.items].sort((a, b) => Date.parse(b.importedAt) - Date.parse(a.importedAt));
      } else {
        subfolders = folders.filter(entry => entry.parentID === folderID);
        files = vault.items.filter(file => (file.folderID ?? null) === folderID);
      }

      const totalCount = subfolders.length + files.length;
      const heading = query ? "Search results" :
        activeFilter === "images" ? "Images" :
        activeFilter === "text" ? "Text files" :
        activeFilter === "recent" ? "Recent imports" :
        folder?.name ?? "Files";

      const head = U.element("div");
      head.className = "archive-canvas-head";
      const headLeft = U.element("div");
      headLeft.style.minWidth = "0";
      const titleRow = U.element("div");
      titleRow.className = "archive-heading-row";
      titleRow.append(U.element("h1", heading));
      const count = U.element("span", totalCount + (totalCount === 1 ? " item" : " items"));
      count.className = "archive-count";
      titleRow.append(count);
      headLeft.append(buildBreadcrumbs(folder, folderMap), titleRow);

      const views = U.element("div");
      views.className = "archive-view-switch";
      views.setAttribute("role", "group");
      views.setAttribute("aria-label", "File view");
      const textView = tool("List view", "list", () => setView(false));
      const gridView = tool("Thumbnail view", "grid", () => setView(true));
      textView.setAttribute("aria-pressed", String(!thumbnailView));
      gridView.setAttribute("aria-pressed", String(thumbnailView));
      views.append(textView, gridView);
      head.append(headLeft, views);
      container.append(head);

      // Session strip
      const strip = U.element("div");
      strip.className = "archive-session-strip";
      const sessionLabel = U.element("span");
      sessionLabel.className = "archive-session-label";
      sessionLabel.append(Activity.icon("unlock"), U.element("span", "Session unlocked"));
      const lockInfo = U.element("span", "Auto-lock · " + (vault.lockAfter / 1000) + "s");
      lockInfo.className = "archive-session-timer";
      strip.append(sessionLabel, lockInfo);
      container.append(strip);

      // Filter chips (hidden during text search to keep results clean)
      if (!query) {
        const chips = U.element("div");
        chips.className = "archive-filter-bar";
        chips.setAttribute("role", "group");
        chips.setAttribute("aria-label", "Archive filters");
        for (const [id, label] of [["all", "All"], ["recent", "Recent"], ["images", "Images"], ["text", "Text"]]) {
          const chip = U.button(label, () => selectFilter(id));
          chip.className = "archive-chip";
          chip.setAttribute("aria-pressed", String(activeFilter === id));
          chips.append(chip);
        }
        if (folder && activeFilter === "all") {
          const settingsChip = U.button("Folder settings", (_, trigger) => folderSettings(folder, trigger));
          settingsChip.className = "archive-chip";
          chips.append(settingsChip);
        }
        container.append(chips);
      }

      const targets = new Map();
      const visibleEntries = [
        ...subfolders.map(entry => ({folder: entry})),
        ...files.map(entry => ({file: entry}))
      ];
      const shown = query ? visibleEntries.slice(0, searchLimit) : visibleEntries;

      if (!shown.length) {
        const empty = U.element("div");
        empty.className = "archive-empty";
        empty.append(Activity.icon(query ? "search" : "folder"),
          U.element("h2", query ? "No matching files" : folder ? "Folder is empty" : "No files yet"),
          U.element("p", query ? "Try another name, folder, or file type." :
            "Import files or create folders to organize your encrypted Archive."));
        if (!query) {
          const actions = U.element("div");
          actions.className = "archive-empty-actions";
          const importBtn = U.button("Import file", () => choose("file"), "primary");
          const folderBtn = U.button("New folder", (_, trigger) => editFolder(null, trigger));
          actions.append(importBtn, folderBtn);
          empty.append(actions);
        }
        container.append(empty);
      } else {
        const list = U.element("div");
        list.className = thumbnailView ? "archive-grid" : "archive-list";

        for (const entry of shown) {
          const isFolder = Boolean(entry.folder);
          const item = entry.folder ?? entry.file;
          const kindInfo = isFolder ? {kind: "folder", icon: "folder"} : fileKind(item.mime);
          const path = query ? T.folderPath(isFolder ? item.parentID : item.folderID, folderMap) : "";
          const subtitle = isFolder ?
            (query ? (path || "Top level") : (folders.filter(f => f.parentID === item.id).length + vault.items.filter(f => f.folderID === item.id).length) + " items") :
            [fileSize(item.size), formatDate(item.importedAt), path].filter(Boolean).join(" · ");

          const control = U.button(item.name, (_, trigger) => {
            if (isFolder) openFolder(item.id);
            else fileActions(item, trigger);
          });
          control.setAttribute("aria-label", item.name + (subtitle ? ", " + subtitle : ""));

          if (thumbnailView) {
            control.className = "archive-card";
            const media = U.element("span");
            media.className = "archive-thumbnail";
            media.dataset.kind = kindInfo.kind;
            const placeholder = Activity.icon(kindInfo.icon);
            media.append(placeholder);
            if (!isFolder && ArchiveImages.supports(item.mime)) {
              const image = U.element("img");
              image.alt = "";
              image.hidden = true;
              media.append(image);
              targets.set(media, {image, file: item, placeholder});
            }
            const body = U.element("span");
            body.className = "archive-card-body";
            const name = U.element("span", item.name);
            name.className = "archive-entry-name";
            const meta = U.element("span", subtitle);
            meta.className = "archive-entry-meta";
            body.append(name, meta);
            control.replaceChildren(media, body);
          } else {
            control.className = "archive-entry-row";
            const badge = U.element("span");
            badge.className = "archive-entry-badge";
            badge.dataset.kind = kindInfo.kind;
            badge.append(Activity.icon(kindInfo.icon));
            const info = U.element("span");
            info.className = "archive-entry-info";
            const name = U.element("span", item.name);
            name.className = "archive-entry-name";
            const meta = U.element("span", subtitle);
            meta.className = "archive-entry-meta";
            info.append(name, meta);
            const chevron = U.element("span", "›");
            chevron.className = "archive-entry-chevron";
            chevron.setAttribute("aria-hidden", "true");
            control.replaceChildren(badge, info, chevron);
          }
          list.append(control);
        }
        container.append(list);

        if (query && visibleEntries.length > searchLimit) {
          const more = U.button("Show more results", () => {
            searchLimit += 40;
            renderCanvas();
          });
          more.className = "archive-more-btn";
          container.append(more);
        }
      }

      const cleanup = ArchiveImages.loadThumbnails(targets, readThumbnail);
      navigation.setMain(container, cleanup);
    }

    function nameField(value, limit) {
      const name = U.input("text", limit);
      name.value = value;
      name.required = true;
      name.autocomplete = "off";
      name.spellcheck = false;
      name.enterKeyHint = "done";
      return name;
    }

    function editFolder(folder, trigger) {
      const panel = U.element("div");
      const notes = U.status();
      const name = nameField(folder?.name ?? "", 255);
      const fields = [U.label("Folder name", name)];
      const destination = folder ? folderSelect(folder.parentID, folder.id) : null;
      if (destination) fields.push(U.label("Parent folder", destination));
      panel.append(form(folder ? "Save folder" : "Create folder", fields, () => act(async start => {
        if (folder) await vault.updateFolder(folder.id, name.value, destination.value || null);
        else await vault.createFolder(name.value, folderID);
        if (start === generation) showFiles(folder ? "Folder updated." : "Folder created.");
      }, notes)), notes);
      navigation.pushSheet(folder ? "Rename or move folder" : "New folder", panel, {trigger});
    }

    function folderSettings(folder, trigger) {
      const menu = U.element("div");
      menu.append(row("Rename or move folder", "folder", (_, control) => editFolder(folder, control), {submenu: true}),
        row("Delete empty folder", "delete", (_, control) => confirmDelete(folder, control, true),
          {submenu: true, important: true}));
      navigation.openSheet(folder.name, menu, {trigger});
    }

    function fileActions(item, trigger) {
      const menu = U.element("div");
      const image = ArchiveImages.supports(item.mime);
      const meta = U.element("p", [fileSize(item.size), item.mime, formatDate(item.importedAt)].filter(Boolean).join(" · "));
      meta.className = "private-sheet-meta";
      menu.append(meta);
      if (image || item.mime.startsWith("text/")) {
        const preview = row("Preview", "preview", (_, control) => showPreview(item, control), {submenu: !image});
        if (image) preview.setAttribute("aria-haspopup", "dialog");
        menu.append(preview);
      }
      menu.append(row("Rename or move", "folder", (_, control) => editFile(item, control), {submenu: true}),
        row("Export file", "share", (_, control) => showExport(item, control), {submenu: true}),
        U.element("hr"), row("Delete file", "delete", (_, control) => confirmDelete(item, control),
          {submenu: true, important: true}));
      navigation.openSheet(item.name, menu, {trigger});
    }

    function folderSelect(selected, exclude) {
      const destination = U.element("select");
      destination.setAttribute("aria-label", exclude ? "Parent folder" : "Folder");
      const folders = new Map(vault.folders.map(folder => [folder.id, folder]));
      function option(name, id) {
        const choice = U.element("option", name);
        choice.value = id;
        destination.append(choice);
      }
      option("Files (top level)", "");
      for (const folder of folders.values()) {
        if (!T.isWithin(folder.id, exclude, folders)) option(T.folderPath(folder.id, folders), folder.id);
      }
      destination.value = selected ?? "";
      return destination;
    }

    function editFile(item, trigger) {
      const panel = U.element("div");
      const notes = U.status();
      const name = nameField(item.name, 4096);
      const destination = folderSelect(item.folderID);
      const fields = [U.label("File name", name), U.label("Folder", destination)];
      panel.append(form("Save changes", fields, () => act(async start => {
        await vault.updateFile(item.id, name.value, destination.value || null);
        if (start === generation) showFiles("File updated.");
      }, notes)), notes);
      navigation.pushSheet("Rename or move", panel, {trigger});
    }

    function showPreview(item, trigger) {
      if (running) return;
      if (ArchiveImages.supports(item.mime)) {
        const start = generation;
        const preview = ArchiveImages.preview(surface, item.name, () => {
          closePreview = undefined;
          if (start === generation) trigger?.focus?.({preventScroll: true});
        });
        closePreview = preview.close;
        act(revision => vault.withFile(item.id, bytes => {
          if (revision === generation) preview.show(bytes, item.mime);
        }), preview.notes);
        return;
      }
      const panel = U.element("div");
      const notes = U.status();
      panel.append(notes);
      navigation.pushSheet("Preview", panel, {trigger, cleanup: () => panel.replaceChildren()});
      act(start => vault.withFile(item.id, bytes => {
        if (generation !== start || !panel.isConnected) return;
        const {text, truncated} = textPreview(bytes);
        const preview = U.element("pre", text);
        preview.className = "file-preview";
        panel.append(preview);
        if (truncated) panel.append(U.element("p", "Preview limited to the first 128 KiB."));
      }), notes);
    }

    function warning(message) {
      const text = U.element("p", message);
      text.className = "warning";
      return text;
    }

    function showExport(item, trigger) {
      const panel = U.element("div");
      const notes = U.status();
      const download = U.element("div");
      let downloadURL;
      let expiration;
      function revoke() {
        clearTimeout(expiration);
        if (downloadURL) URL.revokeObjectURL(downloadURL);
        downloadURL = undefined;
        download.replaceChildren();
      }
      const prepare = U.button("Prepare download", () => act(start => vault.withFile(item.id, bytes => {
        revoke();
        if (generation !== start || !download.isConnected) return;
        const link = U.element("a", "Download file");
        link.className = "download";
        link.download = filename(item.name);
        downloadURL = URL.createObjectURL(new Blob([bytes], {type: "application/octet-stream"}));
        link.href = downloadURL;
        link.addEventListener("click", event => {
          if (!event.isTrusted) {
            event.preventDefault();
            return;
          }
          clearTimeout(expiration);
          expiration = setTimeout(revoke, 1_000);
        });
        download.append(link);
        expiration = setTimeout(() => {
          revoke();
          notes.textContent = "The download link expired. Prepare it again to export this file.";
        }, downloadWindow);
      }), notes));
      prepare.className = "primary";
      panel.append(warning("Export creates an unencrypted copy. Choose a destination you trust."), prepare, notes, download);
      navigation.pushSheet("Export file", panel, {trigger, cleanup: revoke});
    }

    function confirmDelete(item, trigger, folder = false) {
      const panel = U.element("div");
      const notes = U.status();
      const confirm = U.button("Confirm deletion", () => act(async start => {
        if (folder) await vault.deleteFolder(item.id);
        else await vault.delete(item.id);
        if (start !== generation) return;
        if (folder) folderID = item.parentID;
        showFiles(folder ? "Folder deleted." : "File deleted.");
      }, notes));
      confirm.className = "important";
      panel.append(warning("Delete " + item.name + "?"));
      if (!folder) panel.append(U.element("p", item.erasable ?
        "Thalamark will remove this file’s individual key from the current Archive. Copies you exported or backed up may still exist." :
        "This file was imported with an older version. Deletion removes it from your Archive. Old copies may still be readable."));
      panel.append(confirm, U.button("Cancel", () => navigation.back()), notes);
      navigation.pushSheet(folder ? "Delete folder" : "Delete file", panel, {trigger});
    }

    function choose(kind) {
      if (running) return;
      picking = true;
      pickerFolder = folderID;
      pickers.get(kind).click();
    }

    function showPendingImport() {
      const panel = U.element("div");
      const status = U.status();
      if (pending?.until < Date.now()) clearPending();
      if (!pending) {
        status.textContent = "Choose a file to import.";
        panel.append(status);
        navigation.openSheet("Import", panel);
        return status;
      }
      const destination = vault.folders.find(folder => folder.id === pending.folderID);
      if (destination) panel.append(U.element("p", "Destination: " + destination.name));
      if (pending.kind === "transfer") {
        const pass = password("off");
        panel.append(form("Import encrypted transfer", [U.label("Native transfer passphrase", pass)], () => {
          const phrase = pass.value;
          pass.value = "";
          importPending(phrase, status);
        }));
      } else {
        const finish = U.button("Finish import", () => importPending(undefined, status), "primary");
        panel.append(finish);
      }
      panel.append(U.button("Cancel import", () => { clearPending(); navigation.closeSheets(true); }), status);
      navigation.openSheet("Finish import", panel);
      return status;
    }

    function importPending(passphrase, notes) {
      const input = pending;
      if (!input || input.until < Date.now()) {
        clearPending();
        showPendingImport().textContent = "Choose the file again.";
        return;
      }
      act(async start => {
        const importing = vault.importFile(input.file, passphrase, input.folderID);
        passphrase = undefined;
        await importing;
        if (start !== generation) return;
        clearPending();
        folderID = input.folderID;
        activeFilter = "all";
        showFiles(input.kind === "transfer" ? "File migrated." : "File imported.");
      }, notes);
    }

    function saveDiscoveryName(name) {
      if (!vault.touch()) return Promise.reject(new Error("The Archive locked. Unlock it and try again."));
      resetTimer();
      // This port is opened only by the authenticated settings form. It carries no key or passphrase.
      return new Promise((resolve, reject) => {
        const port = browser.runtime.connect({name: "archive-settings"});
        let settled = false;
        const finish = (error, disconnected = false) => {
          if (settled) return;
          settled = true;
          cancelRename = undefined;
          clearTimeout(deadline);
          if (!disconnected) port.disconnect();
          if (error) reject(new Error(error));
          else resolve();
        };
        const deadline = setTimeout(() => finish("The new name could not be saved."), 5000);
        cancelRename = () => finish("The Archive is locked.");
        port.onDisconnect.addListener(() => finish("The Archive settings connection closed.", true));
        port.onMessage.addListener(reply => finish(reply?.saved ? undefined : reply?.error || "The new name could not be saved."));
        try {
          port.postMessage({name});
        } catch {
          finish("The new name could not be saved.");
        }
      });
    }

    function showDiscoveryName(trigger) {
      const panel = U.element("div");
      const notes = U.status();
      const name = U.input("text", 120);
      name.required = true;
      name.autocomplete = "off";
      name.autocapitalize = "none";
      name.spellcheck = false;
      name.enterKeyHint = "done";
      panel.append(form("Save name", [U.label("New discovery name", name)], () => act(async start => {
        await saveDiscoveryName(name.value.trim());
        name.value = "";
        if (start === generation) {
          navigation.closeSheets(false);
          navigation.toast("Discovery name updated.");
        }
      }, notes)), notes);
      navigation.openSheet("Discovery name", panel, {trigger});
    }

    function showInactivityLock(trigger) {
      const panel = U.element("div");
      const notes = U.status();
      const delay = U.element("select");
      delay.setAttribute("aria-label", "Idle time before lock");
      for (const milliseconds of T.lockChoices) {
        const option = U.element("option", milliseconds / 1000 + " seconds");
        option.value = milliseconds;
        delay.append(option);
      }
      delay.value = String(vault.lockAfter);
      panel.append(U.element("p", "The Archive also locks when you leave or hide this tab."),
        form("Save lock delay", [U.label("Idle time before lock", delay)], () => act(async start => {
          await vault.setLockAfter(Number(delay.value));
          if (start === generation) {
            resetTimer();
            showFiles("Lock delay saved.");
          }
        }, notes)), notes);
      navigation.openSheet("Inactivity lock", panel, {trigger});
    }

    function showPrivacySecurity(trigger) {
      const panel = U.element("div");
      panel.append(
        U.element("p", "Your passphrase protects encrypted files and names on this device. The Archive has no passphrase recovery."),
        U.element("p", "The discovery name opens the passphrase prompt. Files are accessible only in the unlocked Thalamark tab."),
        U.element("p", "Lock the Archive before handing someone your device. An unlocked device or browser can expose visible files. Downloads are plaintext."),
        U.element("p", "New imports have individual keys. Deleting them removes those keys from the current Archive. Device backups, browser remnants, and exported copies can survive."));
      navigation.openSheet("Privacy and security", panel, {trigger});
    }

    for (const event of ["pointerdown", "keydown", "wheel", "touchmove"]) {
      document.addEventListener(event, activity, {capture: true, passive: true, signal: listeners.signal});
    }
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") lock("Archive locked.", picking);
    }, {signal: listeners.signal});
    window.addEventListener("pagehide", () => lock(), {signal: listeners.signal});
    act(async () => {
      exists = await vault.exists();
      if (!disposed) renderLocked();
    });
    return () => {
      disposed = true;
      listeners.abort();
      lock();
      pickerHost.remove();
      root.replaceChildren();
    };
  }

  return {mount};
})();
