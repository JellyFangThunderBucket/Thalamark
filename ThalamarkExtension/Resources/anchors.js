"use strict";

globalThis.Anchors = (() => {
  const {contextLength, quoteLimit, validAnchor} = globalThis.AnnotationData ??
    require("./annotations.js");
  const excluded = "script,style,noscript,template,textarea,input,select,button,option,iframe,object,embed,canvas,[hidden],[aria-hidden=true],[contenteditable],[data-thalamark-ui]";
  const block = "address,article,aside,blockquote,dd,div,dl,dt,fieldset,figcaption,figure,footer,form,h1,h2,h3,h4,h5,h6,header,hr,li,main,nav,ol,p,pre,section,table,td,th,tr,ul";

  function makeIndex(root) {
    const document = root.ownerDocument;
    const entries = [];
    const parts = [];
    let length = 0;
    let lastBlock = null;
    let gap = false;
    const walker = document.createTreeWalker(root, 5, { // SHOW_ELEMENT | SHOW_TEXT
      acceptNode(node) {
        if (node.nodeType === 1) {
          if (node.hasAttribute("data-thalamark-ui")) return 2;
          if (node.matches(excluded) || node.isContentEditable) {
            gap = true;
            return 2; // FILTER_REJECT prunes the subtree.
          }
          if (node.localName === "br") gap = true;
          return 3;
        }
        return node.data ? 1 : 3;
      }
    });
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      const container = parent.closest(block);
      if (length && (gap || container !== lastBlock)) {
        parts.push("\n");
        length++;
      }
      const start = length;
      parts.push(node.data);
      length += node.length;
      entries.push({node, start, end: length});
      lastBlock = container;
      gap = false;
    }
    return {text: parts.join(""), entries};
  }

  function capture(index, range) {
    if (!range || range.collapsed) return null;
    if ([range.startContainer, range.endContainer].some(node => {
      const element = node.nodeType === 1 ? node : node.parentElement;
      return !element || element.isContentEditable || element.closest(excluded);
    })) return null;

    let start;
    let end;
    for (const entry of index.entries) {
      if (!range.intersectsNode(entry.node)) continue;
      const left = entry.node === range.startContainer ? range.startOffset : 0;
      const right = entry.node === range.endContainer ? range.endOffset : entry.node.length;
      if (left >= right) continue;
      start ??= entry.start + left;
      end = entry.start + right;
    }
    if (start === undefined || end - start > quoteLimit) return null;
    const exact = index.text.slice(start, end);
    if (!exact.trim()) return null;
    return {
      start, end, exact,
      prefix: index.text.slice(Math.max(0, start - contextLength), start),
      suffix: index.text.slice(end, end + contextLength)
    };
  }

  const maxCandidates = 1000;
  const shortQuote = 16;
  const partialContext = 16;

  function contextScore(expected, actual, before) {
    if (!expected) return 0;
    if (expected === actual) return 2;
    const length = Math.min(expected.length, actual.length);
    let matching = 0;
    while (matching < length && (before ?
      expected.at(-1 - matching) === actual.at(-1 - matching) : expected[matching] === actual[matching])) matching++;
    if (matching < partialContext) return 0;
    const fragment = before ? expected.slice(-matching) : expected.slice(0, matching);
    return /[\p{L}\p{N}]/u.test(fragment) ? 1 : 0;
  }

  function bestMatch(text, {exact, prefix, suffix}, first, savedPosition, minimumWithoutContext) {
    const hits = [];
    for (let found = first; found !== -1; found = text.indexOf(exact, found + 1)) {
      hits.push(found);
      if (hits.length > maxCandidates) return null;
    }

    let best = null;
    let bestScore = 0;
    let tied = false;
    for (const found of hits) {
      const left = text.slice(Math.max(0, found - prefix.length), found);
      const right = text.slice(found + exact.length, found + exact.length + suffix.length);
      const score = contextScore(prefix, left, true) + contextScore(suffix, right, false);
      if (hits.length === 1) {
        return score || found === savedPosition || exact.trim().length >= minimumWithoutContext ?
          {start: found, end: found + exact.length} : null;
      }
      if (score > bestScore) {
        best = found;
        bestScore = score;
        tied = false;
      } else if (score === bestScore) {
        tied = true;
      }
    }
    return best === null || tied ? null : {start: best, end: best + exact.length};
  }

  function collapseWhitespace(text) {
    const shifts = [];
    let removed = 0;
    const normalized = text.replace(/\s+/gu, (run, offset) => {
      if (run.length > 1) {
        removed += run.length - 1;
        shifts.push({end: offset + run.length - removed, removed});
      }
      return " ";
    });
    return {
      text: normalized,
      original(offset) {
        let low = 0;
        let high = shifts.length;
        while (low < high) {
          const mid = (low + high) >>> 1;
          if (shifts[mid].end <= offset) low = mid + 1;
          else high = mid;
        }
        return offset + (shifts[low - 1]?.removed ?? 0);
      }
    };
  }

  function resolver(text) {
    let reflowed;
    return anchor => {
      if (!validAnchor(anchor)) return null;
      const first = text.indexOf(anchor.exact);
      if (first !== -1) return bestMatch(text, anchor, first, anchor.start, shortQuote);

      // Only whitespace may change in a recovered quote. Ambiguous exact matches stay unresolved.
      reflowed ??= collapseWhitespace(text);
      const collapse = value => value.replace(/\s+/gu, " ");
      const normalized = {exact: collapse(anchor.exact), prefix: collapse(anchor.prefix), suffix: collapse(anchor.suffix)};
      const position = bestMatch(reflowed.text, normalized, reflowed.text.indexOf(normalized.exact), -1, 2 * shortQuote);
      return position && {start: reflowed.original(position.start), end: reflowed.original(position.end)};
    };
  }

  function resolve(text, anchor) { return resolver(text)(anchor); }

  function ranges(index, position) {
    const result = [];
    // Find the first intersecting entry without rescanning the page for each annotation.
    let low = 0;
    let high = index.entries.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (index.entries[mid].end <= position.start) low = mid + 1;
      else high = mid;
    }
    for (let i = low; i < index.entries.length; i++) {
      const {node, start, end} = index.entries[i];
      if (start >= position.end) break;
      const range = node.ownerDocument.createRange();
      range.setStart(node, Math.max(start, position.start) - start);
      range.setEnd(node, Math.min(end, position.end) - start);
      result.push(range);
    }
    return result;
  }

  return {makeIndex, capture, resolver, resolve, ranges};
})();

if (typeof module !== "undefined") module.exports = globalThis.Anchors;
