"use strict";

globalThis.AnnotationData = (() => {
  const version = 1;
  const pagePrefix = "annotations:v1:";
  const sitePrefix = "site:v1:";
  const quoteLimit = 12000;
  const noteLimit = 12000;
  const contextLength = 48;
  const marks = Object.freeze({aqua: "Aqua", gold: "Gold", orange: "Orange"});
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
          (r.tags !== undefined && !normalizeTags(r.tags)) ||
          typeof r.createdAt !== "string" || typeof r.updatedAt !== "string")) {
      throw new Error("Stored annotations could not be read.");
    }
    return bucket.records;
  }

  function anchors(records) {
    return records.map(({id, anchor, mark}) => mark === undefined ? {id, anchor} : {id, anchor, mark});
  }

  function searchText(record) {
    return [record.url, record.title, record.anchor.exact, record.note, ...(record.tags ?? [])].map(folded).join("\n");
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
      "Mark: " + marks[record.mark ?? "aqua"],
      record.tags?.length ? "Tags: " + record.tags.join(", ") : "",
      record.anchor.exact, record.note
    ].filter(Boolean).join("\n\n")).join("\n\n———\n\n");
  }

  return {version, pagePrefix, sitePrefix, quoteLimit, noteLimit, contextLength, marks, tagLimit, tagLength, bulkLimit,
    pageURL, origin, validID, validAnchor, validNote, normalizeTags, changes, decodeBucket, anchors, searchText,
    terms, matches, exportText};
})();

if (typeof module !== "undefined") module.exports = globalThis.AnnotationData;
