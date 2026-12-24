import { EditorView, keymap } from "@codemirror/view";
import {
  ensureSyntaxTree,
  LanguageDescription,
  syntaxHighlighting,
} from "@codemirror/language";
import { tagHighlighter, tags } from "@lezer/highlight";
import { markdownLanguage } from "@codemirror/lang-markdown";

// Unknown names (including text/plaintext) remain editable plain text. Only load a
// grammar when the corresponding fence is actually encountered.
export const codeLanguages = [
  LanguageDescription.of({
    name: "Python",
    alias: ["py", "python3"],
    load: async () => (await import("@codemirror/lang-python")).python(),
  }),
  LanguageDescription.of({
    name: "JavaScript",
    alias: ["js", "jsx"],
    load: async () =>
      (await import("@codemirror/lang-javascript")).javascript({ jsx: true }),
  }),
  LanguageDescription.of({
    name: "TypeScript",
    alias: ["ts", "tsx"],
    load: async () =>
      (await import("@codemirror/lang-javascript")).javascript({
        typescript: true,
        jsx: true,
      }),
  }),
  LanguageDescription.of({
    name: "JSON",
    load: async () => (await import("@codemirror/lang-json")).json(),
  }),
  LanguageDescription.of({
    name: "HTML",
    load: async () => (await import("@codemirror/lang-html")).html(),
  }),
  LanguageDescription.of({
    name: "CSS",
    load: async () => (await import("@codemirror/lang-css")).css(),
  }),
];
const markdownRoot = markdownLanguage.parser.parse("").type;
export const codeHighlight = syntaxHighlighting(
  tagHighlighter(
    [
      { tag: [tags.keyword, tags.modifier], class: "code-keyword" },
      { tag: [tags.string, tags.regexp], class: "code-string" },
      {
        tag: [tags.number, tags.bool, tags.null, tags.atom],
        class: "code-number",
      },
      { tag: tags.comment, class: "code-comment" },
      {
        tag: [
          tags.function(tags.variableName),
          tags.tagName,
          tags.typeName,
          tags.propertyName,
        ],
        class: "code-name",
      },
    ],
    { scope: (top) => top !== markdownRoot },
  ),
);

function fenceAt(view: EditorView, pos: number) {
  const tree = ensureSyntaxTree(view.state, pos, 30);
  for (const side of [-1, 1] as const) {
    for (let n = tree?.resolve(pos, side); n; n = n.parent ?? undefined)
      if (n.name === "FencedCode") return n;
  }
}
function leave(view: EditorView, mode: "any" | "closing" | "last" | "click") {
  const { doc, selection } = view.state;
  if (view.composing || (!selection.main.empty && mode !== "click"))
    return false;
  const pos = mode === "click" ? doc.length : selection.main.head;
  const fence = fenceAt(view, pos);
  if (!fence) return false;
  const marks = fence.getChildren("CodeMark"),
    open = marks[0],
    close = marks[1];
  if (!open) return false;
  const end = doc.lineAt(fence.to);
  if (
    (mode === "closing" || mode === "last") &&
    (!close ||
      doc.lineAt(pos).number !== end.number ||
      (mode === "last" && end.to !== doc.length))
  )
    return false;
  // Use existing prose below the block when possible. At EOF create just the
  // missing closing fence (if any) and a real, undoable paragraph outside it.
  let insert = "";
  if (end.to === doc.length) {
    if (!close) {
      const prefix = doc
        .sliceString(doc.lineAt(open.from).from, open.from)
        .replace(/[^>\t ]/g, " ");
      insert =
        (end.length ? "\n" : "") + prefix + doc.sliceString(open.from, open.to);
    }
    insert += "\n";
  }
  view.dispatch({
    changes: insert ? { from: end.to, insert } : undefined,
    selection: { anchor: end.to + (insert.length || 1) },
    scrollIntoView: true,
    userEvent: insert ? "input" : "select",
  });
  return true;
}
export const fenceNavigation = [
  keymap.of([
    { key: "Mod-Enter", run: (v) => leave(v, "any") },
    { key: "Enter", run: (v) => leave(v, "closing") },
    { key: "ArrowDown", run: (v) => leave(v, "last") },
  ]),
  EditorView.domEventHandlers({
    mousedown(event, view) {
      if (
        event.button ||
        event.shiftKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      )
        return false;
      const last = view.contentDOM.lastElementChild;
      if (
        !last ||
        event.clientY <= last.getBoundingClientRect().bottom ||
        !leave(view, "click")
      )
        return false;
      event.preventDefault();
      view.focus();
      return true;
    },
  }),
];
