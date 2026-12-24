import type { MarkdownConfig } from "@lezer/markdown";

const highlight = { resolve: "Highlight", mark: "HighlightMark" };
// Resolve paired delimiters in the parser (rather than replacing text), so
// escapes, code spans, links and nested emphasis keep their normal precedence.
export const highlights: MarkdownConfig = {
  defineNodes: ["Highlight", "HighlightMark"],
  parseInline: [
    {
      name: "Highlight",
      after: "Emphasis",
      parse(cx, next, pos) {
        if (next !== 61 || cx.char(pos + 1) !== 61) return -1;
        const before = pos > cx.offset ? cx.slice(pos - 1, pos) : " ";
        const after = cx.slice(pos + 2, pos + 3) || " ";
        const punctuation = /[\p{P}\p{S}]/u;
        const left =
          !/\s/.test(after) &&
          (!punctuation.test(after) ||
            /\s/.test(before) ||
            punctuation.test(before));
        const right =
          !/\s/.test(before) &&
          (!punctuation.test(before) ||
            /\s/.test(after) ||
            punctuation.test(after));
        return cx.addDelimiter(highlight, pos, pos + 2, left, right);
      },
    },
  ],
};
