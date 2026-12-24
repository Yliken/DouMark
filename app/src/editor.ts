import {
  Compartment,
  EditorState,
  Prec,
  type Extension,
} from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { defaultKeymap } from "@codemirror/commands";
import { LanguageDescription } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { highlights } from "./markdown-extensions";
import { Manuscript } from "./document";
import { rich, formatTools, fileLocation } from "./markup";
import { codeHighlight, codeLanguages, fenceNavigation } from "./code";
const richMode = [rich, Prec.highest(fenceNavigation)];
export class Paper {
  readonly view: EditorView;
  source = false;
  private location = new Compartment();
  private mode = new Compartment();
  private reveal?: Animation;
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
          markdown({
            base: markdownLanguage,
            extensions: [highlights],
            codeLanguages: (name) =>
              LanguageDescription.matchLanguageName(codeLanguages, name, false),
            completeHTMLTags: false,
          }),
          EditorView.lineWrapping,
          this.mode.of(richMode),
          codeHighlight,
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
  setSource(value: boolean, interactive = false) {
    if (value === this.source) return;
    const { view } = this;
    const reconfigure = this.mode.reconfigure(
      value ? EditorView.editorAttributes.of({ class: "source" }) : richMode,
    );
    this.source = value;
    view.dispatch({
      effects: interactive ? [view.scrollSnapshot(), reconfigure] : reconfigure,
    });

    // Animate presentation only: typing, selection and undo never wait for a transition.
    const from =
      this.reveal?.playState === "running"
        ? getComputedStyle(view.dom).opacity
        : "0.58";
    this.reveal?.cancel();
    if (interactive && !matchMedia("(prefers-reduced-motion: reduce)").matches)
      this.reveal = view.dom.animate([{ opacity: from }, { opacity: 1 }], {
        duration: 170,
        easing: "ease-out",
      });
  }
  destroy() {
    this.reveal?.cancel();
    this.doc.views.delete(this.view);
    this.view.destroy();
  }
}
