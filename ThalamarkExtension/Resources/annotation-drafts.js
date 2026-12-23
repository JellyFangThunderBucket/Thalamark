"use strict";

globalThis.AnnotationDrafts = (() => {
  const A = globalThis.AnnotationData ?? require("./annotations.js");
  const version = 1;
  const tagInputLimit = A.tagLimit * (A.tagLength + 2);

  function decode(raw, url) {
    if (raw?.version !== version || !A.validID(raw.stamp) || !raw.fields || typeof raw.fields !== "object") return null;
    const {tags, ...fields} = raw.fields;
    if (!A.changes(fields) || (tags !== undefined && (typeof tags !== "string" || tags.length > tagInputLimit))) return null;
    if (url && (!A.validID(raw.id) || (raw.selection != null && !A.validCapture(raw.selection, url)))) return null;
    return raw;
  }

  async function read(key, url, storage = browser.storage.local) {
    return decode((await storage.get(key))[key], url);
  }

  function write(key, value, storage = browser.storage.local) {
    const draft = {...value, version, stamp: crypto.randomUUID()};
    return {draft, saved: storage.set({[key]: draft})};
  }

  async function clear(key, stamp, storage = browser.storage.local) {
    const current = (await storage.get(key))[key];
    if (current?.stamp === stamp) await storage.remove(key);
  }

  return {decode, read, write, clear, tagInputLimit};
})();

if (typeof module !== "undefined") module.exports = globalThis.AnnotationDrafts;
