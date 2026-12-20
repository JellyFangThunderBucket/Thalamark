"use strict";

globalThis.NoteMarkdown = (() => {
  function render(document, source) {
    const result = document.createDocumentFragment();
    function node(tag, parent, text) {
      const element = document.createElement(tag);
      if (text !== undefined) element.textContent = text;
      parent.append(element);
      return element;
    }

    function inline(parent, text) {
      const tokens = /\x60([^\x60\n]+)\x60|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|(?<!!)\[([^\]\n]+)\]\(([^\s)]+)\)/gu;
      let offset = 0;
      for (const match of text.matchAll(tokens)) {
        parent.append(text.slice(offset, match.index));
        const [literal, code, bold, emphasis, label, href] = match;
        if (code) node("code", parent, code);
        else if (bold) node("strong", parent, bold);
        else if (emphasis) node("em", parent, emphasis);
        else {
          const url = AnnotationData.pageURL(href);
          if (url && !new URL(href).username && !new URL(href).password) {
            const link = node("a", parent, label);
            link.href = url;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
          } else parent.append(literal);
        }
        offset = match.index + literal.length;
      }
      parent.append(text.slice(offset));
    }

    const lines = source.replace(/\r\n?/g, "\n").split("\n");
    const heading = /^(#{1,3})\s+(.+)$/u;
    const list = /^\s*(?:([-*])|\d+\.)\s+(.+)$/u;
    let index = 0;
    while (index < lines.length) {
      const line = lines[index++];
      if (!line.trim()) continue;
      if (line.startsWith("\x60\x60\x60")) {
        const code = [];
        while (index < lines.length && !/^\x60\x60\x60\s*$/u.test(lines[index])) code.push(lines[index++]);
        if (index < lines.length) index++;
        node("code", node("pre", result), code.join("\n"));
      } else if (heading.test(line)) {
        const [, hashes, text] = heading.exec(line);
        inline(node("h" + (hashes.length + 2), result), text);
      } else if (list.test(line)) {
        let match = list.exec(line);
        const unordered = Boolean(match[1]);
        const group = node(unordered ? "ul" : "ol", result);
        while (match && Boolean(match[1]) === unordered) {
          inline(node("li", group), match[2]);
          match = list.exec(lines[index] ?? "");
          if (match && Boolean(match[1]) === unordered) index++;
        }
      } else {
        const paragraph = [line];
        while (lines[index]?.trim() && !heading.test(lines[index]) && !list.test(lines[index]) &&
            !lines[index].startsWith("\x60\x60\x60")) paragraph.push(lines[index++]);
        inline(node("p", result), paragraph.join("\n"));
      }
    }
    return result;
  }

  return {render};
})();

if (typeof module !== "undefined") module.exports = globalThis.NoteMarkdown;
