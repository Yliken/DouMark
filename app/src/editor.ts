import {
  Compartment,
  EditorState,
  Prec,
  type Extension,
} from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { defaultKeymap } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { Manuscript } from "./document";
import { rich, formatTools, fileLocation } from "./markup";
export class Paper {
  readonly view: EditorView;
  source = false;
  private location = new Compartment();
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
          this.location.of(fileLocation.of(null)),
          formatTools,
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
  setLocation(path: string | null) {
    if (this.view.state.facet(fileLocation) !== path)
      this.view.dispatch({
        effects: this.location.reconfigure(fileLocation.of(path)),
      });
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
