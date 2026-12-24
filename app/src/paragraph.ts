import type { EditorView } from "@codemirror/view";

/** Change only line prefixes; the manuscript keeps history and original line endings. */
export function prefixParagraphs(view: EditorView, prefix: string) {
  if (view.composing) return;
  const { doc, selection } = view.state;
  const { from, to, anchor, head } = selection.main;
  const first = doc.lineAt(from),
    end = doc.lineAt(to);
  const last =
    !selection.main.empty && end.from === to ? end.number - 1 : end.number;
  const edits = [];
  for (let i = first.number; i <= last; i++) {
    const line = doc.line(i);
    const indent = /^ {0,3}/.exec(line.text)![0].length;
    const marker =
      prefix === "> "
        ? ""
        : (/^#{1,6}(?:[ \t]+|$)/.exec(line.text.slice(indent))?.[0] ?? "");
    if (marker === prefix) continue;
    const pos = line.from + indent;
    edits.push({ from: pos, to: pos + marker.length, insert: prefix });
  }
  const changes = view.state.changes(edits);
  if (!changes.empty)
    view.dispatch({
      changes,
      selection: {
        anchor: changes.mapPos(anchor, 1),
        head: changes.mapPos(head, 1),
      },
      userEvent: "input.paragraph",
    });
  view.focus();
}
