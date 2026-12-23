"use strict";

globalThis.PageTools = (() => {
  const A = globalThis.AnnotationData ?? require("./annotations.js");
  const primary = Object.freeze({
    annotations: "Annotate", highlight: "Highlight", underline: "Underline", notebook: "Notebook",
    search: "Search", settings: "Settings"
  });
  const extra = Object.freeze({bookmarks: "Bookmarks", share: "Share", reading: "Reading Mode", info: "Page Info"});
  const panels = Object.freeze({...primary, ...extra});
  const bookmarkKey = "bookmarks:v1";
  const pagePanels = new Set(["share", "reading", "info"]);
  const folderLimit = 80;
  const titleLimit = 250;
  const ignored = "script,style,noscript,template,nav,aside,footer,form,button,input,textarea,select,svg,canvas,iframe,object,embed,[hidden],[aria-hidden=true],[contenteditable],[role=navigation],[role=banner],[data-thalamark-ui]";
  const blocks = "h1,h2,h3,h4,h5,h6,p,li,blockquote,pre,dt,dd";
  const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, {granularity: "word"}) : null;
  const readingLimit = 120_000;

  function metadata(document, url) {
    const clean = A.pageURL(url);
    if (!clean) return null;
    const domain = new URL(clean).hostname;
    return {url: clean, domain, title: document.title.trim().slice(0, titleLimit) || domain};
  }

  function words(text) {
    if (!segmenter) return text.match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu)?.length ?? 0;
    let count = 0;
    for (const part of segmenter.segment(text)) if (part.isWordLike) count++;
    return count;
  }

  function walk(root) {
    if (!root || root.closest(ignored)) return {blocks: [], count: 0, truncated: false};
    const document = root.ownerDocument;
    for (let node = root; node; node = node.parentElement) {
      const style = document.defaultView.getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden") return {blocks: [], count: 0, truncated: false};
    }
    const result = [];
    let previous;
    let raw = "";
    let length = 0;
    let truncated = false;
    const walker = document.createTreeWalker(root, 5, {
      acceptNode(node) {
        if (node.nodeType !== 1) return node.data ? 1 : 3;
        if (node.matches(ignored)) return 2;
        const style = document.defaultView.getComputedStyle(node);
        if (style.display === "none" || style.visibility === "hidden") return 2;
        return node.localName === "br" ? 1 : 3;
      }
    });
    function flush() {
      const kind = previous?.localName;
      const text = kind === "pre" ? raw.trim() : raw.replace(/\s+/g, " ").trim();
      raw = "";
      if (text) result.push({kind: /^(?:h[1-6]|li|blockquote|pre)$/.test(kind) ? kind : "p", text});
    }
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      const block = parent.closest(blocks) ?? parent.closest("div,section,article,main,body") ?? root;
      if (block !== previous) {
        flush();
        previous = block;
      }
      const value = node.nodeType === 1 ? "\n" : node.data;
      raw += value.slice(0, readingLimit - length);
      length += value.length;
      if (length >= readingLimit) {
        truncated = true;
        break;
      }
    }
    flush();
    return {blocks: result, count: words(result.map(block => block.text).join(" ")), truncated};
  }

  function summarize(document, url, includeText) {
    const page = metadata(document, url);
    if (!page) return null;
    const article = document.querySelector("main article, [role=main] article") ?? document.querySelector("article");
    const main = document.querySelector("main,[role=main]");
    let text = walk(article ?? main ?? document.body);
    if (article && main && text.count < 30) text = walk(main);
    if (!text.count && (article || main)) text = walk(document.body);
    return {...page, count: text.count, minutes: Math.ceil(text.count / 220), truncated: text.truncated,
      ...(includeText ? {blocks: text.blocks} : {})};
  }

  function bookmarkFields(fields) {
    if (!fields || typeof fields.title !== "string" || typeof fields.folder !== "string" ||
        fields.title.length > titleLimit || fields.folder.length > folderLimit) return null;
    return {title: fields.title.trim(), folder: fields.folder.trim()};
  }

  function bookmarkList(bucket) {
    if (bucket === undefined) return [];
    if (bucket?.version !== 1 || !Array.isArray(bucket.items) ||
        bucket.items.some(item => !item || !A.validID(item.id) || !A.pageURL(item.url) ||
          !bookmarkFields(item) || typeof item.createdAt !== "string")) throw new Error("Bookmarks could not be read.");
    return bucket.items;
  }

  return {primary, extra, panels, pagePanels, bookmarkKey, folderLimit, titleLimit, metadata, summarize, words,
    bookmarkFields, bookmarkList};
})();

if (typeof module !== "undefined") module.exports = globalThis.PageTools;
