import { Facet, type Range } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  keymap,
  showTooltip,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { IterMode } from "@lezer/common";
import { syntaxTree } from "@codemirror/language";
import { call } from "./files";
import { button } from "./dom";
export const fileLocation = Facet.define<string | null, string | null>({
  combine: (v) => v[0] ?? null,
});
class Glyph extends WidgetType {
  constructor(
    readonly text: string,
    readonly css: string,
  ) {
    super();
  }
  eq(w: Glyph) {
    return w.text === this.text && w.css === this.css;
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = this.css;
    el.textContent = this.text;
    return el;
  }
}
class Task extends WidgetType {
  constructor(readonly checked: boolean) {
    super();
  }
  eq(w: Task) {
    return w.checked === this.checked;
  }
  toDOM(view: EditorView) {
    const e = document.createElement("input");
    e.type = "checkbox";
    e.checked = this.checked;
    e.setAttribute("aria-label", "完成任务");
    e.onchange = () => {
      const at = view.posAtDOM(e);
      view.dispatch({
        changes: { from: at, to: at + 3, insert: e.checked ? "[x]" : "[ ]" },
        userEvent: "input.task",
      });
      view.focus();
    };
    return e;
  }
}
class Picture extends WidgetType {
  constructor(
    readonly source: string,
    readonly alt: string,
    readonly file: string | null,
  ) {
    super();
  }
  eq(w: Picture) {
    return (
      w.source === this.source && w.alt === this.alt && w.file === this.file
    );
  }
  toDOM() {
    const box = document.createElement("span");
    box.className = "picture";
    box.title = this.source;
    box.textContent = "▧ " + (this.alt || "图片");
    const image = document.createElement("img");
    image.alt = this.alt;
    image.onload = () => box.replaceChildren(image);
    if (/^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(this.source))
      image.src = this.source;
    else if (this.file && !/^\w+:|^[/\\]/.test(this.source)) {
      let relative = this.source;
      try {
        relative = decodeURIComponent(relative);
      } catch {
        /* Literal percent in a user-authored path. */
      }
      call<ArrayBuffer>("read_picture", {
        document: this.file,
        relative,
      })
        .then((bytes) => {
          if (box.isConnected) {
            image.src = URL.createObjectURL(new Blob([bytes]));
            box.dataset.blob = image.src;
          }
        })
        .catch(() => {});
    }
    return box;
  }
  destroy(box: HTMLElement) {
    if (box.dataset.blob) URL.revokeObjectURL(box.dataset.blob);
  }
}
const spanStyles: Record<string, string> = {
  StrongEmphasis: "strong",
  Emphasis: "em",
  Strikethrough: "strike",
  Subscript: "subscript",
  Superscript: "superscript",
  Highlight: "highlight",
};
function decorate(view: EditorView) {
  const ranges: Range<Decoration>[] = [],
    doc = view.state.doc;
  // Positions on either side of a hidden delimiter must be reachable by mouse or arrow.
  const head = view.hasFocus ? view.state.selection.main.head : -1;
  const at = (from: number, to: number) => from <= head && head <= to;
  const quoteDepth = new Map<number, number>();
  const line = (p: number, css: string) =>
    ranges.push(Decoration.line({ class: css }).range(doc.lineAt(p).from));
  const mark = (
    a: number,
    b: number,
    css: string,
    attrs?: Record<string, string>,
  ) => {
    if (b > a)
      ranges.push(
        Decoration.mark({ class: css, attributes: attrs }).range(a, b),
      );
  };
  const marker = (
    a: number,
    b: number,
    {
      reveal = at(a, b),
      widget,
    }: { reveal?: boolean; widget?: WidgetType } = {},
  ) => {
    if (reveal) mark(a, b, "md-marker");
    else if (b > a)
      ranges.push(Decoration.replace({ widget, atomic: true }).range(a, b));
  };
  for (const { from, to } of view.visibleRanges)
    syntaxTree(view.state).iterate({
      from,
      to,
      mode: IterMode.IgnoreMounts,
      enter(n) {
        const val = () => doc.sliceString(n.from, n.to);
        const heading = /^(?:ATX|Setext)Heading([1-6])$/.exec(n.name);
        if (heading) line(n.from, "heading h" + heading[1]);
        switch (n.name) {
          case "HeaderMark": {
            let end = n.to;
            while (
              end < doc.lineAt(n.to).to &&
              /[ \t]/.test(doc.sliceString(end, end + 1))
            )
              end++;
            marker(n.from, end);
            break;
          }
          case "ListMark":
            if (/^[-*+]$/.test(val()))
              marker(n.from, n.to, { widget: new Glyph("•", "bullet") });
            break;
          case "TaskMarker":
            marker(n.from, n.to, { widget: new Task(/x/i.test(val())) });
            break;
          case "Blockquote": {
            let depth = 1;
            for (let p = n.node.parent; p; p = p.parent)
              if (p.name === "Blockquote") depth++;
            const last = doc.lineAt(Math.min(to, n.to)).number;
            for (
              let i = doc.lineAt(Math.max(from, n.from)).number;
              i <= last;
              i++
            )
              quoteDepth.set(i, Math.max(quoteDepth.get(i) ?? 0, depth));
            break;
          }
          case "QuoteMark": {
            const space = doc.sliceString(n.to, n.to + 1);
            marker(n.from, n.to + (space === " " || space === "\t" ? 1 : 0));
            break;
          }
          case "StrongEmphasis":
          case "Emphasis":
          case "Strikethrough":
          case "Subscript":
          case "Superscript":
          case "Highlight": {
            const open = n.node.firstChild,
              close = n.node.lastChild;
            if (open && close) mark(open.to, close.from, spanStyles[n.name]);
            break;
          }
          case "URL": {
            const parent = n.node.parent;
            // Ordinary link destinations are handled by the surrounding Link node.
            if (
              parent &&
              !["Image", "Link", "LinkReference"].includes(parent.name)
            )
              mark(n.from, n.to, "link", { title: val() });
            break;
          }
          case "LinkMark": {
            const parent = n.node.parent;
            if (parent?.name === "Autolink")
              marker(n.from, n.to, { reveal: at(parent.from, parent.to) });
            break;
          }
          case "CodeInfo":
            mark(n.from, n.to, "code-info");
            break;
          case "StrikethroughMark":
          case "SubscriptMark":
          case "SuperscriptMark":
          case "HighlightMark":
          case "EmphasisMark":
          case "CodeMark": {
            const span = n.node.parent;
            const inline = n.name !== "CodeMark" || span?.name === "InlineCode";
            marker(n.from, n.to, {
              reveal: inline && span ? at(span.from, span.to) : undefined,
            });
            break;
          }
          case "Escape":
            // Only the backslash is markup; the escaped punctuation stays literal.
            marker(n.from, n.from + 1, { reveal: at(n.from, n.to) });
            break;
          case "InlineCode":
            mark(n.from, n.to, "inline-code");
            break;
          case "FencedCode":
          case "CodeBlock": {
            let start = doc.lineAt(Math.max(from, n.from)).number,
              stop = doc.lineAt(Math.min(to, n.to)).number;
            for (let i = start; i <= stop; i++)
              line(
                doc.line(i).from,
                "code-line" +
                  (i === doc.lineAt(n.from).number ? " code-start" : "") +
                  (i === doc.lineAt(n.to).number ? " code-end" : ""),
              );
            break;
          }
          case "HorizontalRule":
            marker(n.from, n.to, { widget: new Glyph("", "rule") });
            break;
          case "Link":
          case "Image": {
            const url = n.node.getChild("URL"),
              marks = n.node.getChildren("LinkMark");
            if (
              !url ||
              marks.length < 4 ||
              doc.lineAt(n.from).number !== doc.lineAt(n.to).number
            )
              break;
            const href = doc
              .sliceString(url.from, url.to)
              .replace(/^<|>$/g, "");
            // At the trailing edge of an inserted image the caret is already outside it.
            const reveal =
              at(n.from, n.to) && (n.name !== "Image" || head !== n.to);
            if (n.name === "Image" && !reveal) {
              marker(n.from, n.to, {
                reveal: false,
                widget: new Picture(
                  href,
                  doc.sliceString(marks[0].to, marks[1].from),
                  view.state.facet(fileLocation),
                ),
              });
              return false;
            }
            marker(n.from, marks[0].to, { reveal });
            if (n.name === "Link")
              mark(marks[0].to, marks[1].from, "link", { title: href });
            marker(marks[1].from, n.to, { reveal });
            break;
          }
          case "TableHeader":
            line(n.from, "table-row table-head");
            break;
          case "TableRow":
            line(n.from, "table-row");
            break;
          case "TableCell":
            mark(n.from, n.to, "table-cell");
            break;
          case "TableDelimiter":
            if (n.node.parent?.name === "Table") {
              if (!at(n.from, n.to)) line(n.from, "table-divider");
              marker(n.from, n.to, { widget: new Glyph("", "rule") });
            } else
              marker(n.from, n.to, { widget: new Glyph("│", "table-edge") });
            break;
        }
      },
    });
  for (const [number, depth] of quoteDepth)
    ranges.push(
      Decoration.line({
        class: "quote",
        attributes: { style: `--quote-depth:${depth}` },
      }).range(doc.line(number).from),
    );
  return Decoration.set(ranges, true);
}
export const rich = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(v: EditorView) {
      this.decorations = decorate(v);
    }
    update(u: ViewUpdate) {
      if (u.view.composing) this.decorations = this.decorations.map(u.changes);
      else if (
        u.docChanged ||
        u.viewportChanged ||
        u.focusChanged ||
        syntaxTree(u.startState) !== syntaxTree(u.state) ||
        u.transactions.length
      )
        this.decorations = decorate(u.view);
    }
  },
  {
    decorations: (p) => p.decorations,
    provide: (p) =>
      EditorView.atomicRanges.of(
        (v) =>
          v.plugin(p)?.decorations.update({
            filter: (_a, _b, d) => d.spec.atomic === true,
          }) ?? Decoration.none,
      ),
  },
);
export function format(v: EditorView, mode: string) {
  const { from, to } = v.state.selection.main;
  if (from === to || v.composing) return false;
  const wrap = (start: string, end: string) => {
    v.dispatch({
      changes: [
        { from, insert: start },
        { from: to, insert: end },
      ],
      selection: { anchor: from + start.length, head: to + start.length },
      userEvent: "input.format",
    });
    v.focus();
  };
  if (mode !== "link") {
    wrap(mode, mode);
    return true;
  }
  const dlg = document.createElement("dialog"),
    form = document.createElement("form"),
    url = document.createElement("input");
  url.placeholder = "链接地址";
  url.setAttribute("aria-label", "链接地址");
  const apply = button("插入链接", () => {}),
    cancel = button("取消", () => dlg.close());
  cancel.type = "button";
  form.append(url, apply, cancel);
  dlg.append(form);
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!url.value.trim()) return;
    dlg.close();
    wrap(
      "[",
      "](" +
        url.value
          .trim()
          .replace(/[()\s]/g, (c) => "%" + c.charCodeAt(0).toString(16)) +
        ")",
    );
  };
  dlg.onclose = () => {
    dlg.remove();
    v.focus();
  };
  document.body.append(dlg);
  dlg.showModal();
  url.focus();
  return true;
}
export const formatTools = [
  keymap.of([
    { key: "Mod-b", run: (v) => format(v, "**") },
    { key: "Mod-i", run: (v) => format(v, "*") },
    { key: "Mod-k", run: (v) => format(v, "link") },
  ]),
  showTooltip.compute(["selection"], (s) => {
    const r = s.selection.main;
    if (r.empty) return null;
    return {
      pos: r.from,
      end: r.to,
      above: true,
      create(view) {
        const dom = document.createElement("div");
        dom.className = "format-tools";
        for (const [name, m] of [
          ["加粗", "**"],
          ["斜体", "*"],
          ["链接", "link"],
        ]) {
          const b = button(name, () => format(view, m));
          b.onmousedown = (e) => e.preventDefault();
          dom.append(b);
        }
        return { dom };
      },
    };
  }),
];
