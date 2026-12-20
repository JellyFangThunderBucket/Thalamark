"use strict";

globalThis.ArchiveUI = (() => {
  const U = ThalamarkUI;
  const T = ArchiveCatalog;
  const row = PrivateNavigation.row;
  const sizes = ["B", "KB", "MB", "GB"];
  const sizeFormat = new Intl.NumberFormat(undefined, {maximumFractionDigits: 1});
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

  function filename(name) {
    const clean = name.replace(/[\/\\:\u0000-\u001f\u007f]/g, "_").trim();
    return clean && !clean.startsWith(".") ? clean : "Archive file";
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
          if (kind === "transfer") showImport();
          else importPending(undefined, showImport());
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
      notes.textContent = "";
      running = Promise.resolve(thumbnailRead).then(() => {
        if (!disposed && start === generation) return task(start);
      }).then(message => {
        if (!disposed && start === generation) notes.textContent = message ?? "";
      }, error => {
        if (!disposed && start === generation) {
          const message = error?.message || "The Archive could not complete this action.";
          if (!vault.unlocked && wasUnlocked) lock(message);
          else notes.textContent = message;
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
          navigation.show([
            {name: "Files", icon: "folder", menu: true, action: () => showFiles()},
            {name: "Import", icon: "import", menu: true, action: () => showImport()},
            {name: "Settings", icon: "settings", menu: true, action: () => showSettings()},
            {name: "Lock", icon: "lock", action: () => lock()},
            {name: "Close", icon: "close", action: () => lock("Archive closed.")}
          ]);
          if (pending) showImport();
          else showFiles();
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

    function showFiles(message, focusView = false) {
      const list = U.element("div");
      const folders = vault.folders;
      const folder = folders.find(entry => entry.id === folderID);
      const subfolders = folders.filter(entry => entry.parentID === folderID);
      const files = vault.items.filter(file => (file.folderID ?? null) === folderID);
      const controls = U.element("div");
      controls.className = "archive-file-tools";
      const views = U.element("div");
      views.setAttribute("role", "group");
      views.setAttribute("aria-label", "File view");
      function setView(value) {
        if (thumbnailView === value) return;
        thumbnailView = value;
        showFiles(undefined, true);
      }
      const textView = tool("List view", "list", () => setView(false));
      const gridView = tool("Thumbnail view", "grid", () => setView(true));
      textView.setAttribute("aria-pressed", String(!thumbnailView));
      gridView.setAttribute("aria-pressed", String(thumbnailView));
      views.append(textView, gridView);
      const add = tool("New folder", "new-folder", (_, trigger) => editFolder(null, trigger));
      add.setAttribute("aria-expanded", "false");
      const actions = U.element("div");
      const find = tool("Search Archive", "search", (_, trigger) => showSearch(trigger));
      find.setAttribute("aria-expanded", "false");
      actions.append(add, find);
      controls.append(actions, views);
      list.append(controls);
      if (message) {
        const status = U.status();
        status.textContent = message;
        list.append(status);
      }
      if (folder) {
        list.append(row("Parent folder", "dismiss", () => {
          folderID = folder.parentID;
          showFiles();
        }), row("Folder settings", "settings", (_, trigger) => folderSettings(folder, trigger), {submenu: true}));
      }
      if (!subfolders.length && !files.length) list.append(U.element("p", folder ? "Folder is empty." : "No files imported."));
      const entries = U.element("div");
      const targets = new Map();
      if (thumbnailView) entries.className = "archive-grid";

      function entry(name, icon, action, file) {
        const control = row(name, icon, action, {submenu: true});
        const label = control.children[1];
        const title = U.element("span", name);
        title.className = "archive-file-name";
        label.replaceChildren(title);
        control.setAttribute("aria-label", name);
        control.title = name;
        if (file) {
          const size = fileSize(file.size);
          label.append(U.element("small", size));
          control.setAttribute("aria-description", size);
        }
        if (thumbnailView) {
          const placeholder = control.firstElementChild;
          const media = U.element("span");
          media.className = "archive-thumbnail";
          media.append(placeholder);
          if (file && ArchiveImages.supports(file.mime)) {
            const image = U.element("img");
            image.alt = "";
            image.hidden = true;
            media.append(image);
            targets.set(media, {image, file, placeholder});
          }
          control.prepend(media);
        }
        entries.append(control);
      }

      for (const subfolder of subfolders) {
        entry(subfolder.name, "folder", () => {
          folderID = subfolder.id;
          showFiles();
        });
      }
      for (const file of files) entry(file.name, "file", (_, trigger) => fileActions(file, trigger), file);
      list.append(entries);
      const cleanup = ArchiveImages.loadThumbnails(targets, readThumbnail);
      navigation.open("Files", folder?.name ?? "Files", list,
        {wide: thumbnailView, menu: true, cleanup, focus: !focusView});
      if (focusView) (thumbnailView ? gridView : textView).focus({preventScroll: true});
    }

    function showSearch(trigger) {
      const panel = U.element("div");
      const notes = U.status();
      const query = U.input("search", 1024);
      query.autocomplete = "off";
      query.spellcheck = false;
      const matches = U.element("ul");
      matches.className = "archive-results";
      const folderMap = new Map(vault.folders.map(folder => [folder.id, folder]));
      const files = vault.items.map(file => ({file, name: file.name, path: T.folderPath(file.folderID, folderMap)}));
      const folders = [...folderMap.values()].map(folder =>
        ({folder, name: folder.name, path: T.folderPath(folder.parentID, folderMap)}));
      const fold = value => value.normalize("NFKC").toLowerCase();
      const entries = [...folders, ...files].map(entry =>
        ({...entry, searchable: fold([entry.name, entry.path, entry.file?.mime ?? ""].join(" "))}));
      const batch = 40;
      let limit = batch;
      const more = U.button("Show more results", () => {
        const next = limit;
        limit += batch;
        render();
        matches.children[next]?.querySelector("button")?.focus();
      });
      function render() {
        matches.replaceChildren();
        const terms = fold(query.value).trim().split(/\s+/u).filter(Boolean);
        const results = terms.length ? entries.filter(entry => terms.every(term => entry.searchable.includes(term))) : [];
        notes.textContent = terms.length ? results.length + (results.length === 1 ? " match" : " matches") :
          "Search file names, folders, or types.";
        more.hidden = results.length <= limit;
        for (const entry of results.slice(0, limit)) {
          const item = U.element("li");
          const control = row(entry.name, entry.folder ? "folder" : "file", (_, button) => {
            if (entry.file) fileActions(entry.file, button);
            else {
              folderID = entry.folder.id;
              showFiles();
            }
          }, {submenu: Boolean(entry.file)});
          control.setAttribute("aria-label", entry.name + (entry.path ? " in " + entry.path : ""));
          control.children[1].append(U.element("small", entry.path || "Top level"));
          item.append(control);
          matches.append(item);
        }
      }
      query.addEventListener("input", () => { limit = batch; render(); });
      panel.append(U.label("Search Archive", query), notes, matches, more);
      render();
      navigation.push("Search Archive", panel, {wide: true, menu: true, trigger, cleanup: () => {
        query.value = "";
        entries.length = 0;
        matches.replaceChildren();
      }});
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
      navigation.push(folder ? "Rename or move folder" : "New folder", panel, {wide: true, trigger});
    }

    function folderSettings(folder, trigger) {
      const menu = U.element("div");
      menu.append(row("Rename or move folder", "folder", (_, control) => editFolder(folder, control), {submenu: true}),
        row("Delete empty folder", "delete", (_, control) => confirmDelete(folder, control, true),
          {submenu: true, important: true}));
      navigation.push("Folder settings", menu, {trigger});
    }

    function fileActions(item, trigger) {
      const menu = U.element("div");
      const image = ArchiveImages.supports(item.mime);
      menu.append(U.element("p", fileSize(item.size)));
      if (image || item.mime.startsWith("text/")) {
        const preview = row("Preview", "preview", (_, control) => showPreview(item, control), {submenu: !image});
        if (image) preview.setAttribute("aria-haspopup", "dialog");
        menu.append(preview);
      }
      menu.append(row("Rename or move", "folder", (_, control) => editFile(item, control), {submenu: true}),
        row("Export file", "share", (_, control) => showExport(item, control), {submenu: true}),
        U.element("hr"), row("Delete file", "delete", (_, control) => confirmDelete(item, control),
          {submenu: true, important: true}));
      navigation.push(item.name, menu, {trigger});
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
      navigation.push("Rename or move", panel, {wide: true, trigger});
    }

    function showPreview(item, trigger) {
      if (running) return;
      if (ArchiveImages.supports(item.mime)) {
        const start = generation;
        const preview = ArchiveImages.preview(surface, item.name, () => {
          closePreview = undefined;
          if (start === generation) trigger.focus({preventScroll: true});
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
      navigation.push("Preview", panel, {wide: true, trigger, cleanup: () => panel.replaceChildren()});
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
      navigation.push("Export file", panel, {wide: true, trigger, cleanup: revoke});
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
      navigation.push(folder ? "Delete folder" : "Delete file", panel, {wide: true, trigger});
    }

    function choose(kind) {
      if (running) return;
      picking = true;
      pickerFolder = folderID;
      pickers.get(kind).click();
    }

    function showImport() {
      const menu = U.element("div");
      const notes = U.status();
      if (pending?.until < Date.now()) clearPending();
      const destination = vault.folders.find(folder => folder.id === (pending ? pending.folderID : folderID));
      if (destination) menu.append(U.element("p", "Import into " + destination.name));
      menu.append(row("Import from Files", "file", () => choose("file")),
        row("Import from Photos", "photo", () => choose("photo")), U.element("hr"),
        row("Import native transfer", "import", () => choose("transfer")),
        U.element("p", "25 MiB per file. Safari may supply a different representation of a Photos asset."),
        notes);
      navigation.open("Import", "Import", menu);
      if (pending) {
        const transfer = U.element("div");
        const status = U.status();
        if (pending.kind === "transfer") {
          const pass = password("off");
          transfer.append(form("Import encrypted transfer", [U.label("Native transfer passphrase", pass)], () => {
            const phrase = pass.value;
            pass.value = "";
            importPending(phrase, status);
          }));
        } else transfer.append(U.button("Finish import", () => importPending(undefined, status)));
        transfer.append(U.button("Cancel import", () => { clearPending(); navigation.back(); }), status);
        navigation.push("Finish import", transfer, {wide: true});
      }
      return notes;
    }

    function importPending(passphrase, notes) {
      const input = pending;
      if (!input || input.until < Date.now()) {
        clearPending();
        showImport().textContent = "Choose the file again.";
        return;
      }
      act(async start => {
        const importing = vault.importFile(input.file, passphrase, input.folderID);
        passphrase = undefined;
        await importing;
        if (start !== generation) return;
        clearPending();
        folderID = input.folderID;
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

    function showSettings() {
      const menu = U.element("div");
      menu.append(row("Discovery name", "search", (_, trigger) => {
        const panel = U.element("div");
        const notes = U.status();
        const name = U.input("text", 120);
        name.required = true;
        name.autocomplete = "off";
        name.autocapitalize = "none";
        name.spellcheck = false;
        name.enterKeyHint = "done";
        panel.append(form("Save name", [U.label("New discovery name", name)], () => act(async () => {
          await saveDiscoveryName(name.value.trim());
          name.value = "";
          return "Discovery name updated.";
        }, notes)), notes);
        navigation.push("Discovery name", panel, {wide: true, trigger});
      }, {submenu: true}),
      row("Inactivity lock", "lock", (_, trigger) => {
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
            if (start === generation) resetTimer();
            return "Lock delay saved.";
          }, notes)), notes);
        navigation.push("Inactivity lock", panel, {wide: true, trigger});
      }, {submenu: true}),
      row("Privacy and security", "info", (_, trigger) => {
        const panel = U.element("div");
        panel.append(
          U.element("p", "Your passphrase protects encrypted files and names on this device. The Archive has no passphrase recovery."),
          U.element("p", "The discovery name opens the passphrase prompt. Files are accessible only in the unlocked Thalamark tab."),
          U.element("p", "Lock the Archive before handing someone your device. An unlocked device or browser can expose visible files. Downloads are plaintext."),
          U.element("p", "New imports have individual keys. Deleting them removes those keys from the current Archive. Device backups, browser remnants, and exported copies can survive."));
        navigation.push("Privacy and security", panel, {wide: true, trigger});
      }, {submenu: true}));
      navigation.open("Settings", "Archive settings", menu);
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
