"use strict";

globalThis.AnnotationComposer = (() => {
  const A = AnnotationData;
  const D = AnnotationDrafts;
  let groupID = 0;

  function choice(U, options, initial, label) {
    const select = U.element("select");
    select.setAttribute("aria-label", label);
    for (const [id, name] of Object.entries(options)) {
      const item = U.element("option", name);
      item.value = id;
      select.append(item);
    }
    select.value = initial;
    return select;
  }

  function swatches(initial) {
    const U = ThalamarkUI;
    const group = U.element("fieldset");
    group.className = "annotation-colors";
    const options = U.element("div");
    options.className = "swatches";
    group.append(U.element("legend", "Color"), options);
    const name = "annotation-color-" + ++groupID;
    const radios = new Map();
    const colors = Object.entries(A.marks);
    if (initial === "") colors.push(["", "Keep current colors"]);
    for (const [id, label] of colors) {
      const radio = U.input("radio");
      radio.name = name;
      radio.value = id;
      radio.dataset.field = "mark-" + id;
      const option = U.element("label");
      option.className = id ? "swatch" : "swatch swatch-unchanged";
      option.append(radio);
      if (id) {
        const dot = U.element("span");
        dot.className = "swatch-dot";
        dot.dataset.mark = id;
        dot.setAttribute("aria-hidden", "true");
        option.append(dot);
      }
      option.append(U.element("span", label));
      options.append(option);
      radios.set(id, radio);
    }
    radios.get(initial).checked = true;
    return {
      group,
      get value() { return [...radios.values()].find(radio => radio.checked)?.value; },
      set value(id) { if (radios.has(id)) radios.get(id).checked = true; }
    };
  }

  function mount(root, panel, {request}) {
    const U = ThalamarkUI;
    const defaultStyle = A.composerStyles[panel];
    const title = U.element("h1", PageTools.panels[panel]);
    const status = U.status();
    const passages = U.observePassages();
    const {wrapper, quote, text} = U.passagePreview(passages, "selection", "");
    const form = U.element("form");
    form.hidden = true;
    const fields = U.element("fieldset");
    fields.className = "annotation-fields";
    const note = U.element("textarea");
    note.maxLength = A.noteLimit;
    note.rows = 3;
    const tags = U.input("text", D.tagInputLimit);
    const style = choice(U, A.styles, defaultStyle, "Style");
    const mark = swatches("aqua");
    const save = U.element("button", "Save annotation");
    save.type = "submit";
    const useSelection = U.button("Use current selection", refreshSelection, "use-selection");
    const discard = U.button("Discard draft", discardDraft);
    discard.hidden = true;
    fields.append(U.label("Style", style), mark.group, U.label("Note (Markdown)", note),
      U.label("Tags, separated by commas", tags), save);
    form.append(wrapper, useSelection, fields, discard);
    root.replaceChildren(title, status, form);

    let disposed = false;
    let saving = false;
    let capture;
    let key;
    let draft;
    let pending;
    let selection;

    function paintQuote() {
      const preview = selection?.anchor.exact ?? "Select text on this webpage.";
      if (text.textContent !== preview) text.textContent = preview;
      if (selection) {
        quote.dataset.mark = mark.value;
        quote.dataset.style = style.value;
      } else {
        delete quote.dataset.mark;
        delete quote.dataset.style;
      }
      save.disabled = !selection;
    }

    function persist() {
      if (!key || disposed) return;
      const value = {id: draft?.id ?? crypto.randomUUID(), panel, selection,
        fields: {note: note.value, tags: tags.value, mark: mark.value, style: style.value}};
      const result = D.write(key, value);
      draft = result.draft;
      pending = result.saved;
      discard.hidden = false;
      pending.catch(() => {
        if (!disposed && draft === result.draft) status.textContent = "Draft storage unavailable. Keep this drawer open to preserve your text.";
      });
      paintQuote();
    }

    async function refreshSelection() {
      if (!capture?.url || saving) return;
      try {
        const latest = await request("ui.capture");
        if (disposed) return;
        if (latest.url !== capture.url || !latest.selection) {
          status.textContent = "Select text on this webpage, then try again.";
          return;
        }
        selection = latest.selection;
        status.textContent = "";
        persist();
      } catch (error) { if (!disposed) status.textContent = error.message; }
    }

    async function discardDraft() {
      if (!draft || saving) return;
      saving = true;
      fields.disabled = discard.disabled = useSelection.disabled = true;
      try {
        await pending;
        await D.clear(key, draft.stamp);
        if (disposed) return;
        draft = undefined;
        pending = undefined;
        selection = capture.selection;
        note.value = tags.value = "";
        style.value = defaultStyle;
        mark.value = "aqua";
        discard.hidden = true;
        paintQuote();
        useSelection.focus({preventScroll: true});
        status.textContent = "Draft discarded.";
      } catch (error) { if (!disposed) status.textContent = error.message; }
      finally { saving = fields.disabled = discard.disabled = useSelection.disabled = false; }
    }

    for (const field of [note, tags]) field.addEventListener("input", persist);
    for (const field of [style, mark.group]) field.addEventListener("change", persist);
    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (!event.isTrusted || saving || !selection) return;
      const parsed = A.normalizeTags(tags.value.split(",").map(value => value.trim()).filter(Boolean));
      if (!parsed) {
        status.textContent = "Use up to " + A.tagLimit + " tags of " + A.tagLength + " characters each.";
        return;
      }

      persist();
      const submitted = draft;
      saving = true;
      fields.disabled = discard.disabled = useSelection.disabled = true;
      try {
        // Save the annotation even when the separate draft write runs out of storage.
        await pending.catch(() => {});
        await request("ui.create", {draftID: submitted.id, selection: submitted.selection,
          patch: {...submitted.fields, tags: parsed}});
        const cleared = await D.clear(key, submitted.stamp).then(() => true, () => false);
        if (disposed) return;
        draft = undefined;
        pending = undefined;
        selection = null;
        note.value = tags.value = "";
        discard.hidden = true;
        paintQuote();
        useSelection.focus({preventScroll: true});
        status.textContent = cleared ? "Annotation saved." : "Annotation saved. The draft could not be cleared.";
      } catch (error) { if (!disposed) status.textContent = error.message; }
      finally { saving = fields.disabled = discard.disabled = useSelection.disabled = false; }
    });

    request("ui.capture").then(async state => {
      if (disposed) return;
      capture = state;
      if (!state.enabled) {
        status.textContent = state.url ? "Enable annotations for this site in Settings." : "Open a webpage to annotate it.";
        return;
      }
      key = A.draftKey(state.url);
      const stored = await D.read(key, state.url);
      if (disposed) return;
      if (stored) {
        draft = stored;
        pending = Promise.resolve();
        note.value = stored.fields.note ?? "";
        tags.value = stored.fields.tags ?? "";
        style.value = stored.panel === panel ? stored.fields.style ?? defaultStyle : defaultStyle;
        mark.value = stored.fields.mark ?? "aqua";
        discard.hidden = false;
      }
      selection = stored?.selection ?? state.selection;
      paintQuote();
      form.hidden = false;
    }).catch(error => {
      if (!disposed) status.textContent = error.message;
    });

    return () => {
      disposed = true;
      passages.disconnect();
    };
  }

  return {mount, choice, swatches};
})();
