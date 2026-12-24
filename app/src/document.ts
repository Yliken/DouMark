import {
  EditorState,
  EditorSelection,
  MapMode,
  StateEffect,
  StateField,
  Transaction,
  Text,
  type TransactionSpec,
} from "@codemirror/state";
import {
  history,
  isolateHistory,
  invertedEffects,
  undo,
  redo,
} from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";

type Ending = { pos: number; value: string };
const count = (text: Text) => {
  let n = 0;
  for (const chunk of text) {
    for (const ch of chunk) if (!/\s/u.test(ch)) n++;
  }
  return n;
};
const characters = StateField.define<number>({
  create: (s) => count(s.doc),
  update(value, tr) {
    tr.changes.iterChanges((a, b, _c, _d, insert) => {
      value += count(insert) - count(tr.startState.doc.slice(a, b));
    });
    return value;
  },
});
const restore = StateEffect.define<readonly Ending[]>();
const endings = StateField.define<readonly Ending[]>({
  create: () => [],
  update(marks, tr) {
    // Undo events can be grouped; their inverse effects run in reverse edit order.
    for (const e of [...tr.effects].reverse())
      if (e.is(restore)) return e.value;
    if (!tr.docChanged || !marks.length) return marks;
    return marks.flatMap((m) => {
      const pos = tr.changes.mapPos(m.pos, 1, MapMode.TrackAfter);
      return pos === null ? [] : [{ pos, value: m.value }];
    });
  },
});

/** A single editable source and history. Mounted views own only presentation and selection. */
export class Manuscript {
  state: EditorState;
  readonly views = new Set<EditorView>();
  readonly bom: string;
  readonly newline: string;
  private baseline: Text;
  private baseEnds: readonly Ending[];
  private lastOrigin?: EditorView;
  onChange = () => {};
  constructor(source = "") {
    this.bom = source.startsWith("\uFEFF") ? "\uFEFF" : "";
    source = source.slice(this.bom.length);
    this.newline = source.match(/\r\n|\r|\n/)?.[0] ?? "\n";
    const marks: Ending[] = [];
    let removed = 0;
    const doc = source.replace(/\r\n|\r|\n/g, (value, offset) => {
      if (value !== this.newline) marks.push({ pos: offset - removed, value });
      removed += value.length - 1;
      return "\n";
    });
    this.state = EditorState.create({
      doc,
      extensions: [
        history(),
        characters,
        endings.init(() => marks),
        invertedEffects.of((tr) =>
          tr.docChanged &&
          (tr.startState.field(endings).length ||
            tr.effects.some((e) => e.is(restore)))
            ? [restore.of(tr.startState.field(endings))]
            : [],
        ),
      ],
    });
    this.baseline = this.state.doc;
    this.baseEnds = marks;
  }
  serialize(state = this.state) {
    const text = state.doc.toString(),
      marks = state.field(endings);
    let index = 0;
    return (
      this.bom +
      text.replace(/\n/g, (_, pos) =>
        marks[index]?.pos === pos ? marks[index++].value : this.newline,
      )
    );
  }
  markSaved(state = this.state) {
    this.baseline = state.doc;
    this.baseEnds = state.field(endings);
    this.onChange();
  }
  get characters() {
    return this.state.field(characters);
  }
  get dirty() {
    const marks = this.state.field(endings);
    return (
      !this.baseline.eq(this.state.doc) ||
      !(
        marks === this.baseEnds ||
        (marks.length === this.baseEnds.length &&
          marks.every(
            (m, i) =>
              m.pos === this.baseEnds[i].pos &&
              m.value === this.baseEnds[i].value,
          ))
      )
    );
  }
  receive(view: EditorView, tr: Transaction) {
    view.update([tr]);
    if (!tr.docChanged) return;
    this.select(tr.startState.selection);
    this.publish(
      this.state.update({
        changes: tr.changes,
        selection: tr.newSelection,
        annotations:
          view === this.lastOrigin ? [] : isolateHistory.of("before"),
        userEvent: tr.annotation(Transaction.userEvent),
      }),
      view,
      false,
    );
    this.lastOrigin = view;
  }
  edit(spec: TransactionSpec) {
    this.publish(this.state.update(spec));
  }
  travel(view: EditorView, forward = false) {
    this.select(view.state.selection);
    return (forward ? redo : undo)({
      state: this.state,
      dispatch: (tr) => this.publish(tr, view, true),
    });
  }
  private select(s: EditorSelection) {
    if (!s.eq(this.state.selection))
      this.state = this.state.update({ selection: s }).state;
  }
  private publish(tr: Transaction, origin?: EditorView, historyAction = false) {
    this.state = tr.state;
    for (const view of this.views)
      if (view !== origin || historyAction)
        view.update([
          view.state.update({
            changes: tr.changes,
            selection: view === origin ? tr.newSelection : undefined,
            scrollIntoView: view === origin,
          }),
        ]);
    this.onChange();
  }
}
