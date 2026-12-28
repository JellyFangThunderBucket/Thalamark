"use strict";

globalThis.AnnotationData = (() => {
  const version = 1;
  const pagePrefix = "annotations:v1:";
  const sitePrefix = "site:v1:";
  const quoteLimit = 12000;
  const noteLimit = 12000;
  const contextLength = 48;
  const markColors = Object.freeze({
    aqua: "#9DD9D2", sky: "#87C8F5", iris: "#A2A4F7", lilac: "#D2ACEF", rose: "#F5A6CA",
    coral: "#FA9690", orange: "#FF8811", gold: "#F4D06F", lime: "#C6DE7A", green: "#83CC91"
  });
  const marks = Object.freeze(Object.fromEntries(Object.keys(markColors).map(id => [id, id[0].toUpperCase() + id.slice(1)])));
  const styles = Object.freeze({note: "Note", highlight: "Highlight", underline: "Underline"});
  const composerStyles = Object.freeze({annotations: "note", highlight: "highlight", underline: "underline"});
  const handKey = "launcher-hand:v1";
  const draftPrefix = "annotation-draft:v1:";
  const tagLimit = 12;
  const tagLength = 40;
  const bulkLimit = 250;

  function pageURL(value) {
    if (typeof value !== "string" || value.length > 8192) return null;
    try {
      const url = new URL(value);
      if (!["http:", "https:"].includes(url.protocol)) return null;
      url.username = "";
      url.password = "";
      return url.href;
    } catch {
      return null;
    }
  }

  function origin(value) {
    const url = pageURL(value);
    return url ? new URL(url).origin : null;
  }

  function validID(value) {
    return typeof value === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
  }

  function validAnchor(a) {
    return a && typeof a.exact === "string" && a.exact.trim() && a.exact.length <= quoteLimit &&
      typeof a.prefix === "string" && a.prefix.length <= contextLength &&
      typeof a.suffix === "string" && a.suffix.length <= contextLength &&
      Number.isSafeInteger(a.start) && a.start >= 0 && Number.isSafeInteger(a.end) &&
      a.end - a.start === a.exact.length;
  }

  function validNote(value) { return typeof value === "string" && value.length <= noteLimit; }
  function validMark(value) { return typeof value === "string" && Object.hasOwn(marks, value); }
  function highlightName(style, mark) {
    const prefix = "thalamark-annotations";
    if (style === "highlight") return mark === "aqua" ? prefix : prefix + "-" + mark;
    return prefix + "-" + style + "-" + mark;
  }
  function validStyle(value) { return typeof value === "string" && Object.hasOwn(styles, value); }
  function validHand(value) { return value === "left" || value === "right"; }
  function draftKey(target, edit = false) { return draftPrefix + (edit ? "edit/" : "page/") + target; }
  function validCapture(capture, url) {
    return capture && capture.url === url && typeof capture.title === "string" &&
      capture.title.length <= 512 && validAnchor(capture.anchor);
  }

  function folded(value) { return value.normalize("NFKC").toLowerCase(); }

  function normalizeTags(values) {
    if (!Array.isArray(values) || values.length > tagLimit) return null;
    const tags = new Map();
    for (const value of values) {
      if (typeof value !== "string" || value.length > tagLength || /[\p{Cc},]/u.test(value)) return null;
      const tag = value.trim().normalize("NFC");
      if (tag && !tags.has(folded(tag))) tags.set(folded(tag), tag);
    }
    return [...tags.values()];
  }

  function changes(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const patch = {};
    for (const key of Object.keys(value)) {
      if (key === "note" && validNote(value.note)) patch.note = value.note;
      else if (key === "mark" && validMark(value.mark)) patch.mark = value.mark;
      else if (key === "style" && validStyle(value.style)) patch.style = value.style;
      else if (key === "tags") {
        const tags = normalizeTags(value.tags);
        if (!tags) return null;
        patch.tags = tags;
      } else return null;
    }
    return patch;
  }

  function decodeBucket(bucket, url) {
    if (bucket?.version !== version || !Array.isArray(bucket.records) ||
        bucket.records.some(r => r?.version !== version || r.url !== url || !validID(r.id) ||
          typeof r.title !== "string" || !validAnchor(r.anchor) || !validNote(r.note) ||
          (r.mark !== undefined && !validMark(r.mark)) ||
          (r.style !== undefined && !validStyle(r.style)) ||
          (r.tags !== undefined && !normalizeTags(r.tags)) ||
          typeof r.createdAt !== "string" || typeof r.updatedAt !== "string")) {
      throw new Error("Stored annotations could not be read.");
    }
    return bucket.records;
  }

  function anchors(records) {
    return records.map(({id, anchor, mark, style}) => ({
      id, anchor, ...(mark === undefined ? {} : {mark}), ...(style === undefined ? {} : {style})
    }));
  }

  function searchText(record) {
    return [record.url, record.title, record.anchor.exact, record.note, styles[record.style ?? "highlight"],
      ...(record.tags ?? [])].map(folded).join("\n");
  }

  function terms(query) {
    return [...folded(query).matchAll(/"([^"]+)"|\S+/gu)].map(match => match[1] ?? match[0]);
  }

  function matches(record, query) {
    const text = searchText(record);
    return terms(query).every(value => text.includes(value));
  }

  function exportText(records) {
    return records.map(record => [
      record.title || record.url, record.url, "Updated " + record.updatedAt,
      "Style: " + styles[record.style ?? "highlight"],
      "Mark: " + marks[record.mark ?? "aqua"],
      record.tags?.length ? "Tags: " + record.tags.join(", ") : "",
      record.anchor.exact, record.note
    ].filter(Boolean).join("\n\n")).join("\n\n———\n\n");
  }


  // Page titles, tags and captured text originate on the web. Render them as
  // literal text rather than letting Markdown reinterpret their syntax.
  function markdownLiteral(value) {
    return String(value).replace(/[!-/:-@\x5b-\x60{-~]/g, "\\$&");
  }

  function markdownLine(value) {
    return markdownLiteral(String(value).replace(/\s+/g, " ").trim());
  }

  function markdownQuote(value, literal = true) {
    return String(value).replace(/\r\n?/g, "\n").split("\n")
      .map(line => "> " + (literal ? markdownLiteral(line) : line)).join("\n");
  }

  function exportMarkdown(records) {
    const pages = new Map();
    for (const record of records) {
      if (!pages.has(record.url)) pages.set(record.url, []);
      pages.get(record.url).push(record);
    }
    const sections = ["# Thalamark annotations"];
    if (!records.length) return sections[0] + "\n\nNo annotations.\n";
    for (const [url, annotations] of pages) {
      const title = annotations.find(record => record.title?.trim())?.title || url;
      const safeURL = pageURL(url);
      sections.push("## " + markdownLine(title), "Source: " + (safeURL ? "<" + safeURL + ">" : markdownLine(url)));
      for (const record of [...annotations].sort((a, b) => a.anchor.start - b.anchor.start)) {
        const details = [
          styles[record.style ?? "highlight"],
          marks[record.mark ?? "aqua"],
          record.updatedAt ? "Updated: " + markdownLine(record.updatedAt) : "",
          record.tags?.length ? "Tags: " + record.tags.map(markdownLine).join(", ") : ""
        ].filter(Boolean).join(" · ");
        sections.push(details, markdownQuote(record.anchor.exact));
        if (record.note.trim()) sections.push("**Note**\n\n" + markdownQuote(record.note, false));
      }
    }
    return sections.join("\n\n") + "\n";
  }

  return {version, pagePrefix, sitePrefix, quoteLimit, noteLimit, contextLength, marks, markColors, highlightName, styles, composerStyles,
    handKey, draftKey, validHand, validCapture, tagLimit, tagLength, bulkLimit,
    pageURL, origin, validID, validAnchor, validNote, normalizeTags, changes, decodeBucket, anchors, searchText,
    terms, matches, exportText, exportMarkdown};
})();

if (typeof module !== "undefined") module.exports = globalThis.AnnotationData;
