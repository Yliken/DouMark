import {
  Compartment,
  EditorState,
  Prec,
  type Extension,
  type Range,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  keymap,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { defaultKeymap } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { syntaxTree } from "@codemirror/language";
import { Manuscript } from "./document";

class Bullet extends WidgetType {
  toDOM() {
    const el = document.createElement("span");
    el.className = "bullet";
    el.textContent = "•";
    return el;
  }
}
function decorate(view: EditorView) {
  const ranges: Range<Decoration>[] = [];
  const doc = view.state.doc;
  for (const { from, to } of view.visibleRanges)
    syntaxTree(view.state).iterate({
      from,
      to,
      enter(n) {
        const level = /^ATXHeading([1-6])$/.exec(n.name);
        if (level) {
          const line = doc.lineAt(n.from);
          ranges.push(
            Decoration.line({ class: `heading h${level[1]}` }).range(line.from),
          );
        }
        if (n.name === "HeaderMark") {
          let end = n.to;
          const line = doc.lineAt(end);
          while (end < line.to && /[ \t]/.test(doc.sliceString(end, end + 1)))
            end++;
          ranges.push(Decoration.replace({}).range(n.from, end));
        } else if (
          n.name === "ListMark" &&
          /^[-*+]$/.test(doc.sliceString(n.from, n.to))
        )
          ranges.push(
            Decoration.replace({ widget: new Bullet() }).range(n.from, n.to),
          );
      },
    });
  return Decoration.set(ranges, true);
}
const rich = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = decorate(view);
    }
    update(u: ViewUpdate) {
      if (u.view.composing) {
        this.decorations = this.decorations.map(u.changes);
        return;
      }
      if (
        u.docChanged ||
        u.viewportChanged ||
        syntaxTree(u.startState) !== syntaxTree(u.state) ||
        u.transactions.length
      )
        this.decorations = decorate(u.view);
    }
  },
  {
    decorations: (v) => v.decorations,
    provide: (p) =>
      EditorView.atomicRanges.of(
        (v) => v.plugin(p)?.decorations ?? Decoration.none,
      ),
  },
);

export class Paper {
  readonly view: EditorView;
  source = false;
  private mode = new Compartment();
  constructor(
    readonly doc: Manuscript,
    parent: HTMLElement,
    extra: Extension = [],
  ) {
    this.view = new EditorView({
      parent,
      state: EditorState.create({
        doc: doc.state.doc,
        extensions: [
          markdown({ base: markdownLanguage, completeHTMLTags: false }),
          EditorView.lineWrapping,
          this.mode.of(rich),
          Prec.high(
            keymap.of([
              { key: "Mod-z", run: (v) => doc.travel(v) },
              { key: "Mod-y", run: (v) => doc.travel(v, true) },
              { key: "Mod-Shift-z", run: (v) => doc.travel(v, true) },
            ]),
          ),
          keymap.of(defaultKeymap),
          EditorView.contentAttributes.of({
            "aria-label": "稿纸正文",
            spellcheck: "false",
          }),
          EditorView.domEventHandlers({
            compositionend: (_, v) => {
              requestAnimationFrame(() => {
                if (doc.views.has(v)) v.dispatch({});
              });
              return false;
            },
          }),
          extra,
        ],
      }),
      dispatchTransactions: (trs, v) => {
        for (const tr of trs) doc.receive(v, tr);
      },
    });
    doc.views.add(this.view);
  }
  setSource(value: boolean) {
    this.source = value;
    this.view.dispatch({ effects: this.mode.reconfigure(value ? [] : rich) });
    this.view.dom.classList.toggle("source", value);
  }
  destroy() {
    this.doc.views.delete(this.view);
    this.view.destroy();
  }
}
