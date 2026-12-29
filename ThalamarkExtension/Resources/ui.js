"use strict";

globalThis.ThalamarkUI = (() => {
  const A = AnnotationData;
  const names = PageTools.panels;

  function element(tag, text) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(label, action, variant) {
    const node = element("button", label);
    node.type = "button";
    if (variant) node.classList.add(variant);
    node.addEventListener("click", event => { if (event.isTrusted) action(event, node); });
    return node;
  }

  function status() {
    const node = element("p");
    node.className = "status";
    node.setAttribute("role", "status");
    return node;
  }

  function label(text, field) {
    const node = element("label", text);
    node.append(field);
    return node;
  }

  function input(type, length) {
    const node = element("input");
    node.type = type;
    if (length) node.maxLength = length;
    return node;
  }

  function paintMark(node, mark) {
    if (mark) {
      node.dataset.mark = mark;
      node.style.setProperty("--annotation-mark", A.markColors[mark]);
    } else {
      delete node.dataset.mark;
      node.style.removeProperty("--annotation-mark");
    }
  }

  function observePassages() {
    return new ResizeObserver(entries => {
      const visibility = entries.map(({target, contentRect}) => {
        const quote = target.parentElement;
        const lineHeight = parseFloat(getComputedStyle(quote).lineHeight);
        return {toggle: quote.nextElementSibling, hidden: contentRect.height <= 3 * lineHeight + 1};
      });
      // A visibility change also resizes the enclosing panel. Write after observer delivery.
      requestAnimationFrame(() => {
        for (const {toggle, hidden} of visibility) if (toggle.isConnected) toggle.hidden = hidden;
      });
    });
  }

  function passagePreview(observer, id, value, expanded = false) {
    const wrapper = element("div");
    wrapper.className = "passage-preview";
    const quote = element("blockquote");
    quote.id = "passage-" + id;
    const text = element("span", value);
    quote.append(text);
    const toggle = button("Show full passage", () => expand(!expanded), "passage-toggle");
    toggle.dataset.field = "passage";
    toggle.setAttribute("aria-controls", quote.id);
    toggle.hidden = !expanded;
    function expand(next) {
      expanded = next;
      quote.classList.toggle("is-expanded", next);
      toggle.setAttribute("aria-expanded", String(next));
      toggle.textContent = next ? "Show less" : "Show full passage";
    }
    expand(expanded);
    wrapper.append(quote, toggle);
    observer.observe(text);
    return {wrapper, quote, text};
  }

  function run(report, task) {
    return Promise.resolve().then(task).then(message => { report.textContent = message ?? ""; },
      error => { report.textContent = error?.message || "Thalamark could not complete this action."; });
  }

  function client(source, token) {
    return async (type, details = {}) => {
      const response = await browser.runtime.sendMessage({type, source, token, ...details});
      if (!response || response.error) throw new Error(response?.error ?? "Thalamark is unavailable.");
      return response;
    };
  }

  function mount(root, panel, options) {
    if (PageTools.pagePanels.has(panel) || panel === "bookmarks") return BrowsingToolsUI.mount(root, panel, options);
    if (Object.hasOwn(A.composerStyles, panel)) return AnnotationComposer.mount(root, panel, options);
    const {request, embedded, openArchive, notice} = options;
    const report = status();
    report.textContent = notice ?? "";
    root.replaceChildren(element("h1", names[panel]), report);
    const controls = element("div");
    root.append(controls);
    const list = element("ul");
    const passages = (panel === "notebook" || panel === "search") ? observePassages() : null;
    const edits = new Map();
    const deletions = new Set();
    const selected = new Map();
    const searchCache = new WeakMap();
    const exports = [];
    const pageSize = 50;
    let data;
    let query;
    let scope;
    let archiveMatch;
    let visibleCount = pageSize;
    let bulk;
    let bulkCount;
    let more;
    let hand;
    let theme;
    let sound;
    let soundRow;
    let siteControls;
    let archiveSetup;
    let lookupTimer;
    let lookupRevision = 0;
    let busy = false;
    let disposed = false;
    let refreshTimer;
    let revision = 0;

    function act(task) {
      if (busy || disposed) return;
      busy = true;
      return run(report, task).finally(() => { busy = false; });
    }

    function showAppearance(value) {
      const appearance = Solstice.normalize(value);
      theme.value = appearance.theme;
      sound.checked = appearance.sound;
      soundRow.hidden = appearance.theme !== "pixel";
    }

    async function refresh() {
      const requested = ++revision;
      const latest = await request("ui.data", {panel});
      if (disposed || requested !== revision) return;
      data = latest;
      if (panel === "settings") {
        hand.value = latest.hand;
        hand.disabled = false;
        showAppearance(latest.appearance);
        theme.disabled = sound.disabled = false;
        drawSite();
        drawArchiveSetup();
      } else {
        for (const [id, raw] of Object.entries(latest.drafts ?? {})) {
          const saved = AnnotationDrafts.decode(raw);
          if (saved && !edits.has(id)) edits.set(id, saved);
        }
        drawList();
      }
    }

    function openProtected(value) {
      return act(async () => {
        const result = await request("ui.openArchive", {name: value});
        if (result.opened) return "Archive opened in a Thalamark tab.";
        if (!embedded && !disposed && query.value === value) openArchive();
      });
    }

    function findArchive(openOnMatch = false) {
      const value = query.value;
      const requested = ++lookupRevision;
      clearTimeout(lookupTimer);
      archiveMatch.replaceChildren();
      archiveMatch.hidden = true;
      if (value.length === 0 || value.length > 120) return;
      async function lookup() {
        try {
          const result = await request("ui.checkArchiveName", {name: value});
          if (disposed || requested !== lookupRevision || !result.matches || query.value !== value) return;
          if (openOnMatch) {
            await openProtected(value);
          } else {
            const protectedFile = button(undefined, () => openProtected(value));
            protectedFile.className = "private-entry primary";
            protectedFile.dataset.quiet = "";
            protectedFile.setAttribute("aria-label", value + " · Protected file");
            protectedFile.append(element("span", value), element("small", "Protected file"));
            archiveMatch.append(protectedFile);
            archiveMatch.hidden = false;
          }
        } catch {
          // Keep ordinary annotation search available if the private-name check is unavailable.
        }
      }
      if (openOnMatch) lookup();
      else lookupTimer = setTimeout(lookup, 90);
    }

    async function confirmDelete(record, control, feedback) {
      if (disposed || deletions.has(record.id)) return;
      deletions.add(record.id);
      control.disabled = true;
      control.textContent = "Deleting…";
      feedback.textContent = "";
      try {
        await request("ui.delete", {url: record.url, id: record.id});
        clearEdit(record.id).catch(() => {});
        edits.delete(record.id);
        selected.delete(record.id);
        if (disposed) return;
        revision++;
        data.records = data.records.filter(entry => entry.id !== record.id);
        drawList();
        report.textContent = "Annotation deleted.";
      } catch (error) {
        if (disposed) return;
        if (control.isConnected) feedback.textContent = error.message;
        else report.textContent = error.message;
      } finally {
        deletions.delete(record.id);
        control.disabled = false;
        control.textContent = "Confirm deletion";
        // A storage event can replace the row while the request is in flight.
        if (!disposed && !control.isConnected && data.records.some(entry => entry.id === record.id)) drawList();
      }
    }

    function tagsInput(value = []) {
      const field = input("text", A.tagLimit * (A.tagLength + 2));
      field.value = value.join(", ");
      return field;
    }

    function tagsFrom(field) {
      const tags = A.normalizeTags(field.value.split(",").map(tag => tag.trim()).filter(Boolean));
      if (!tags) throw new Error("Use up to " + A.tagLimit + " tags of " + A.tagLength + " characters each.");
      return tags;
    }

    function clearEdit(id) {
      const draft = edits.get(id);
      return draft ? AnnotationDrafts.clear(A.draftKey(id, true), draft.stamp) : Promise.resolve();
    }

    function remember(id, key, value) {
      const fields = {...edits.get(id)?.fields, [key]: value};
      const {draft, saved} = AnnotationDrafts.write(A.draftKey(id, true), {fields});
      edits.set(id, {...draft, saved});
      saved.catch(() => {
        if (!disposed && edits.get(id)?.stamp === draft.stamp) report.textContent = "This edit draft could not be saved locally.";
      });
    }

    function updateBulkCount() {
      if (bulkCount) bulkCount.textContent = selected.size + " selected";
    }

    function exportBox(title, makeText, kind) {
      const box = element("details");
      const field = element("textarea");
      field.readOnly = true;
      field.rows = 5;
      const update = () => { field.value = box.open && data ? makeText(data.records) : ""; };
      box.addEventListener("toggle", update);
      exports.push(update);
      box.append(element("summary", title),
        element("p", "Exports contain all annotations in plaintext."),
        label("Copyable " + kind, field), button("Copy " + kind, () => {
          update();
          field.focus();
          field.select();
          const fallback = () => { report.textContent = "Use Safari’s selection menu to copy the export."; };
          if (!navigator.clipboard?.writeText) return fallback();
          navigator.clipboard.writeText(field.value).then(() => { report.textContent = "Export copied."; }, fallback);
        }));
      return box;
    }

    function bulkControls() {
      const box = element("details");
      box.className = "annotation-bulk";
      bulkCount = status();
      const mark = AnnotationComposer.swatches("");
      const style = AnnotationComposer.choice(ThalamarkUI, {"": "Keep current styles", ...A.styles}, "", "Style");
      const tags = tagsInput();
      const replace = input("checkbox");
      const remove = element("details");
      async function apply(removeSelected) {
        if (!selected.size) throw new Error("Select annotations first.");
        const patch = {};
        if (!removeSelected) {
          if (mark.value) patch.mark = mark.value;
          if (style.value) patch.style = style.value;
          if (replace.checked) patch.tags = tagsFrom(tags);
          if (!Object.keys(patch).length) throw new Error("Choose a style or color, or select Replace tags.");
        }
        const entries = [...selected].map(([id, url]) => ({id, url}));
        const {changed} = await request("ui.bulk", {entries, patch, remove: removeSelected});
        if (disposed) return;
        const affected = new Set(changed.map(entry => entry.id));
        if (removeSelected) {
          revision++;
          data.records = data.records.filter(record => !affected.has(record.id));
          for (const id of affected) {
            clearEdit(id).catch(() => {});
            edits.delete(id);
          }
        }
        selected.clear();
        remove.open = false;
        drawList();
        if (!removeSelected) await refresh();
        return affected.size + (removeSelected ? " deleted." : " updated.");
      }
      remove.append(element("summary", "Delete selected"),
        button("Confirm bulk deletion", () => act(() => apply(true)), "important"),
        button("Cancel", () => { remove.open = false; }));
      const actions = element("div");
      actions.className = "bulk-fields";
      actions.append(bulkCount, label("Style", style), mark.group, label("Replace tags", replace),
        label("New tags, separated by commas", tags), button("Apply to selected", () => act(() => apply(false))), remove);
      box.append(element("summary", "Bulk actions"), actions);
      box.addEventListener("toggle", () => {
        if (!box.open) {
          selected.clear();
          remove.open = false;
        }
        if (data) drawList();
      });
      return box;
    }

    function drawList() {
      for (const update of exports) update();
      if (scope) {
        scope.options[0].disabled = !data.url;
        if (!data.url) scope.value = "all";
      }
      const open = new Set([...list.querySelectorAll("details.annotation-edit[open]")].map(node => node.closest("li").dataset.annotation));
      const expanded = new Set([...list.querySelectorAll(".passage-toggle[aria-expanded='true']")]
        .map(node => node.closest("li").dataset.annotation));
      const focus = document.activeElement;
      const focusedID = list.contains(focus) ? focus.closest("[data-annotation]")?.dataset.annotation : undefined;
      const focusField = focusedID ? focus.dataset.field : undefined;
      passages.disconnect();
      list.replaceChildren();
      const terms = A.terms(query?.value ?? "");
      const records = data.records.filter(record => (panel === "search" || scope?.value === "all" || record.url === data.url) &&
        (!terms.length || terms.every(term => {
          if (!searchCache.has(record)) searchCache.set(record, A.searchText(record));
          return searchCache.get(record).includes(term);
        })));
      const available = new Set(data.records.map(record => record.id));
      for (const id of selected.keys()) if (!available.has(id)) selected.delete(id);
      updateBulkCount();
      bulk.hidden = !records.length && !bulk.open;
      more.hidden = records.length <= visibleCount;
      if (!records.length) list.append(element("li", "No matching annotations."));
      for (const record of records.slice(0, visibleCount)) {
        const item = element("li");
        item.dataset.annotation = record.id;
        item.tabIndex = -1;
        const {wrapper, quote} = passagePreview(passages, record.id, record.anchor.exact, expanded.has(record.id));
        paintMark(quote, record.mark ?? "aqua");
        quote.dataset.style = record.style ?? "highlight";
        const details = [A.styles[quote.dataset.style] + " · " + A.marks[quote.dataset.mark], ...(record.tags ?? [])];
        const title = element("strong", record.title || record.url);
        title.className = "annotation-title";
        const source = element("div", record.url);
        source.className = "annotation-source";
        const meta = element("p", details.join(" · "));
        meta.className = "annotation-meta";
        if (bulk.open) {
          const checkbox = input("checkbox");
          checkbox.checked = selected.has(record.id);
          checkbox.dataset.field = "selection";
          checkbox.setAttribute("aria-label", "Select annotation: " + record.anchor.exact.slice(0, 80));
          checkbox.addEventListener("change", () => {
            if (!checkbox.checked) selected.delete(record.id);
            else if (selected.size < A.bulkLimit) selected.set(record.id, record.url);
            else {
              checkbox.checked = false;
              report.textContent = "Select up to " + A.bulkLimit + " annotations at a time.";
            }
            updateBulkCount();
          });
          item.append(label("Select", checkbox));
        }
        item.append(title, source, wrapper, meta);
        if (record.url === data.url && data.enabled && Object.hasOwn(data.resolved, record.id)) {
          const attachment = element("p", data.resolved[record.id] ? "Attached on this page" : "Unresolved on this page");
          attachment.className = "annotation-meta";
          item.append(attachment);
        }
        if (record.note) {
          const preview = element("div");
          preview.className = "markdown-note";
          preview.append(NoteMarkdown.render(document, record.note));
          item.append(preview);
        }
        const edit = element("details");
        edit.className = "annotation-edit";
        edit.open = open.has(record.id);
        const draft = edits.get(record.id)?.fields ?? {};
        const note = element("textarea");
        note.maxLength = A.noteLimit;
        note.rows = 2;
        note.value = draft.note ?? record.note;
        note.dataset.field = "note";
        note.addEventListener("input", () => remember(record.id, "note", note.value));
        const tags = tagsInput(record.tags);
        tags.dataset.field = "tags";
        if (draft.tags !== undefined) tags.value = draft.tags;
        tags.addEventListener("input", () => remember(record.id, "tags", tags.value));
        const mark = AnnotationComposer.swatches(draft.mark ?? record.mark ?? "aqua");
        mark.group.addEventListener("change", () => remember(record.id, "mark", mark.value));
        const style = AnnotationComposer.choice(ThalamarkUI, A.styles, draft.style ?? record.style ?? "highlight", "Style");
        style.dataset.field = "style";
        style.addEventListener("change", () => remember(record.id, "style", style.value));
        const save = button("Save annotation", () => act(async () => {
          const submitted = edits.get(record.id);
          const patch = {...submitted?.fields};
          if (patch.tags !== undefined) patch.tags = tagsFrom(tags);
          await submitted?.saved?.catch(() => {});
          if (Object.keys(patch).length) await request("ui.note", {url: record.url, id: record.id, patch});
          if (submitted && edits.get(record.id) === submitted) {
            await clearEdit(record.id).catch(() => {});
            if (edits.get(record.id) === submitted) edits.delete(record.id);
          }
          await refresh();
          return "Annotation saved.";
        }));
        save.dataset.field = "save";
        const fields = element("div");
        fields.className = "annotation-fields";
        fields.append(label("Note", note), label("Tags, separated by commas", tags), label("Style", style), mark.group, save);
        edit.append(element("summary", "Edit annotation"), fields);
        if (panel === "notebook" && record.url === data.url && data.enabled) {
          edit.append(button("Reattach to current selection", () => act(async () => {
            await request("ui.reattach", {url: record.url, id: record.id});
            await refresh();
            return "Annotation reattached.";
          })));
        }
        item.append(edit);
        const confirm = element("details");
        const feedback = status();
        const remove = button("Confirm deletion", (_, control) => confirmDelete(record, control, feedback), "important");
        remove.disabled = deletions.has(record.id);
        confirm.append(element("summary", "Delete annotation"), remove, feedback,
          button("Cancel", () => { confirm.open = false; }));
        item.append(confirm);
        list.append(item);
        if (focusedID === record.id) {
          const target = [...item.querySelectorAll("[data-field]")].find(node => node.dataset.field === focusField);
          (target ?? item).focus({preventScroll: true});
          if (target?.tagName === "TEXTAREA" || (target?.tagName === "INPUT" && target.type === "text")) {
            target.setSelectionRange(focus.selectionStart, focus.selectionEnd);
          }
        }
      }
      if (focusedID && !list.contains(document.activeElement)) list.focus({preventScroll: true});
    }

    function drawSite() {
      siteControls.replaceChildren();
      if (data.url) {
        siteControls.append(button(data.enabled ? "Disable annotations on this site" : "Enable annotations on this site",
          () => act(async () => {
            const desired = !data.enabled;
            await request("ui.site", {enabled: desired});
            await refresh();
            return desired ? "Annotations enabled." : "Annotations disabled for this site.";
          })));
      } else {
        siteControls.append(element("p", "On an HTTP or HTTPS page, grant Thalamark persistent website access from Safari’s extension menu and reload the page."));
      }
    }

    function drawArchiveSetup() {
      if (data.archiveConfigured) {
        archiveSetup.replaceChildren();
        return;
      }
      if (archiveSetup.childNodes.length) return;
      if (embedded) {
        archiveSetup.append(button("Open Archive settings in Safari", () => act(async () => {
          await request("ui.openSettings");
        })));
        return;
      }
      const form = element("form");
      const name = input("text", 120);
      name.autocomplete = "off";
      name.autocapitalize = "none";
      name.spellcheck = false;
      name.required = true;
      name.enterKeyHint = "done";
      const submit = element("button", "Save Archive name");
      submit.type = "submit";
      form.append(element("h2", "Archive discovery"),
        element("p", "Choose a name to find your Archive through Search."),
        label("Archive name", name), submit);
      form.addEventListener("submit", event => {
        event.preventDefault();
        if (!event.isTrusted) return;
        const configured = name.value.trim();
        act(async () => {
          const result = await request("ui.rename", {name: configured});
          if (disposed) return;
          name.value = "";
          revision++;
          data.archiveConfigured = true;
          drawArchiveSetup();
          return result.saved ? "Saved." : "";
        });
      });
      archiveSetup.append(form);
    }

    if (panel === "notebook" || panel === "search") {
      const toolbar = element("div");
      toolbar.className = "annotation-list-heading";
      list.className = "annotation-list";
      list.tabIndex = -1;
      bulk = bulkControls();
      bulk.hidden = true;
      const heading = element("h2", "Saved annotations");
      if (panel === "search") {
        // A protected match occupies the heading's existing space to keep the frame size independent of discovery.
        const headingSlot = element("div");
        headingSlot.className = "search-heading";
        archiveMatch = element("div");
        archiveMatch.className = "archive-match";
        archiveMatch.hidden = true;
        headingSlot.append(heading, archiveMatch);
        toolbar.append(headingSlot, bulk);
      } else {
        toolbar.append(heading, bulk);
      }
      more = button("Show more annotations", () => {
        visibleCount += pageSize;
        drawList();
        list.children[visibleCount - pageSize]?.focus({preventScroll: false});
      });
      more.hidden = true;
      controls.append(toolbar, list, more);
    }

    if (panel === "notebook") {
      scope = element("select");
      for (const [value, text] of [["page", "Page annotations"], ["all", "All annotations"]]) {
        const option = element("option", text);
        option.value = value;
        scope.append(option);
      }
      scope.addEventListener("change", () => {
        selected.clear();
        visibleCount = pageSize;
        if (data) drawList();
      });
      controls.prepend(label("Show", scope));
      controls.append(
        exportBox("Export JSON", records => JSON.stringify({schemaVersion: A.version, annotations: records}, null, 2), "JSON"),
        exportBox("Export Markdown", A.exportMarkdown, "Markdown"),
        exportBox("Export plain text", A.exportText, "plain text"));
    } else if (panel === "search") {
      query = input("search", 1024);
      query.autocomplete = "off";
      query.spellcheck = false;
      query.addEventListener("input", () => {
        selected.clear();
        visibleCount = pageSize;
        if (data) drawList();
        findArchive();
      });
      query.addEventListener("keydown", event => {
        if (event.isTrusted && event.key === "Enter" && !event.isComposing) {
          event.preventDefault();
          findArchive(true);
        }
      });
      controls.prepend(label("Search annotations", query));
    } else {
      siteControls = element("div");
      archiveSetup = element("div");
      archiveSetup.dataset.quiet = "";
      if (embedded) archiveSetup.className = "archive-setup-slot";
      hand = AnnotationComposer.choice(ThalamarkUI, {left: "Left-handed", right: "Right-handed"}, "left", "Launcher position");
      hand.disabled = true;
      hand.addEventListener("change", () => act(async () => {
        const saved = data.hand;
        try {
          await request("ui.hand", {hand: hand.value});
          data.hand = hand.value;
          return "Launcher position saved.";
        } catch (error) {
          hand.value = saved;
          throw error;
        }
      }));
      theme = AnnotationComposer.choice(ThalamarkUI, {solstice: "Solstice", pixel: "Pixel"}, "solstice", "Theme");
      sound = input("checkbox");
      sound.dataset.quiet = "";
      soundRow = label("Pixel click sounds", sound);
      soundRow.hidden = true;
      const appearanceSettings = element("fieldset");
      appearanceSettings.className = "appearance-settings";
      appearanceSettings.append(element("legend", "Appearance"), label("Theme", theme), soundRow);
      theme.disabled = sound.disabled = true;
      function saveAppearance(event) {
        if (!event.isTrusted || !data) return;
        const previous = Solstice.normalize(data.appearance);
        if (busy) {
          showAppearance(previous);
          return;
        }
        const next = {theme: theme.value, sound: sound.checked};
        if (event.target === sound && next.sound) Solstice.feedback(event, next);
        return act(async () => {
          theme.disabled = sound.disabled = true;
          try {
            await request("ui.appearance", next);
            data.appearance = next;
            showAppearance(next);
            return "Appearance saved.";
          } catch (error) {
            showAppearance(previous);
            throw error;
          } finally { theme.disabled = sound.disabled = false; }
        });
      }
      theme.addEventListener("change", saveAppearance);
      sound.addEventListener("change", saveAppearance);
      const other = element("details");
      other.append(element("summary", "Other tools"));
      for (const [id, name] of Object.entries(PageTools.extra)) {
        other.append(button(name, () => act(() => request("ui.openExtra", {panel: id}).then(() => "Opened in a Thalamark tab."))));
      }
      const privacy = element("details");
      privacy.append(element("summary", "Privacy and storage"),
        element("p", "Annotations and bookmarks live in this Safari profile. Anyone with access to the profile can read them. Copies and exports are plaintext."),
        element("p", "Thalamark uses no accounts, sync, or telemetry. Access to Safari and the device is part of your privacy boundary."));
      controls.append(label("Launcher position", hand), appearanceSettings, siteControls, other, privacy, archiveSetup);
    }

    function watch(changes, area) {
      if (area !== "local") return;
      const configurationChanged = Object.hasOwn(changes, "archive-discovery:v1");
      if (hand && data && Object.hasOwn(changes, A.handKey)) {
        data.hand = hand.value = A.validHand(changes[A.handKey].newValue) ? changes[A.handKey].newValue : "left";
      }
      if (theme && data && Object.hasOwn(changes, Solstice.themeKey)) {
        data.appearance = changes[Solstice.themeKey].newValue;
        showAppearance(data.appearance);
      }
      if (panel === "search" && configurationChanged) findArchive();
      const updates = panel === "settings" ? [] : Object.entries(changes).filter(([key]) => key.startsWith(A.pagePrefix));
      if (data && updates.length) {
        try {
          const pages = new Map(updates.map(([key, change]) => {
            const url = key.slice(A.pagePrefix.length);
            return [url, change.newValue === undefined ? [] : A.decodeBucket(change.newValue, url)];
          }));
          revision++;
          data.records = data.records.filter(record => !pages.has(record.url)).concat(...pages.values())
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
          drawList();
        } catch {
          // Re-read the source of truth if a change was malformed.
        }
      }
      if (updates.length || (panel === "settings" && configurationChanged)) {
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => refresh().catch(() => {}), 120);
      }
    }
    browser.storage.onChanged.addListener(watch);
    // Loading stays quiet so a lock or dismissal notice remains visible.
    refresh().catch(error => { if (!disposed) report.textContent = error.message; });
    return () => {
      disposed = true;
      clearTimeout(refreshTimer);
      clearTimeout(lookupTimer);
      passages?.disconnect();
      browser.storage.onChanged.removeListener(watch);
    };
  }

  return {element, button, status, label, input, paintMark, observePassages, passagePreview, run, client, mount};
})();
