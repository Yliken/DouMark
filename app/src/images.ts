import {
  EditorSelection,
  StateEffect,
  StateField,
  type SelectionRange,
} from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { call, message, native, type Sheet } from "./files";
import { pictureDirectory } from "./settings";

const types = "image/png,image/jpeg,image/gif,image/webp";
const pending = StateEffect.define<SelectionRange | null>();
// Map the original drop/paste target while the picker or disk write is pending.
const target = StateField.define<SelectionRange | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(pending)) return e.value;
    if (value && !value.empty && tr.changes.touchesRange(value.from, value.to))
      return null;
    return value?.map(tr.changes, 1) ?? null;
  },
});
const busy = new WeakSet<EditorView>();
function dataOf(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(r.error);
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.readAsDataURL(f);
  });
}
export async function insertImages(
  view: EditorView,
  sheet: Sheet,
  files: File[],
  position?: number,
) {
  if (busy.has(view)) {
    message("请等待上一张图片插入完成。");
    return;
  }
  busy.add(view);
  try {
    if (!native) throw Error("保存本地图片请使用 DouMark 桌面窗口。");
    if (files.some((f) => !f.size || f.size > 8 * 1024 * 1024))
      throw Error("图片不能为空或超过 8 MiB。");
    view.dispatch({
      effects: pending.of(
        position === undefined
          ? view.state.selection.main
          : EditorSelection.cursor(position),
      ),
    });
    if (!sheet.path) await sheet.save(); // A cancelled Save As must not create a directory or a link.
    const path = sheet.path;
    if (!path) return;
    const folder = pictureDirectory(path);
    for (const [i, file] of files.entries()) {
      if (!sheet.doc.views.has(view) || !view.state.field(target)) return;
      const relative = await call<string>("store_picture", {
        document: path,
        folder,
        name: file.name,
        data: await dataOf(file),
      });
      const range = view.state.field(target);
      if (!sheet.doc.views.has(view) || sheet.path !== path || !range)
        throw Error(`图片已保存到 ${relative}；原插入位置已更改，未插入链接。`);
      const url = relative
        .split("/")
        .map((s) =>
          encodeURIComponent(s).replace(/[()]/g, (c) =>
            c === "(" ? "%28" : "%29",
          ),
        )
        .join("/");
      const alt =
        file.name
          .replace(/\.[^.]*$/, "")
          .replace(/[\\\[\]`*_]/g, "\\$&")
          .replace(/[\r\n]/g, " ") || "图片";
      const text = (i ? "\n" : "") + `![${alt}](${url})`,
        end = range.from + text.length;
      view.dispatch({
        changes: { from: range.from, to: range.to, insert: text },
        selection:
          view.state.selection.main.eq(range) || (position !== undefined && !i)
            ? { anchor: end }
            : undefined,
        effects: pending.of(EditorSelection.cursor(end)),
        userEvent: "input.image",
      });
    }
  } catch (err) {
    message(String(err));
  } finally {
    if (sheet.doc.views.has(view)) view.dispatch({ effects: pending.of(null) });
    busy.delete(view);
  }
}
function images(data: DataTransfer | null) {
  return Array.from(data?.files ?? []).filter(
    (f) =>
      f.type.startsWith("image/") || /\.(png|jpe?g|gif|webp)$/i.test(f.name),
  );
}
export function imageInput(sheet: Sheet) {
  return [
    target,
    EditorView.domEventHandlers({
      paste(event, view) {
        const files = images(event.clipboardData);
        if (!files.length) return false;
        event.preventDefault();
        void insertImages(view, sheet, files);
        return true;
      },
      dragover(event) {
        if (
          !Array.from(event.dataTransfer?.items ?? []).some(
            (i) => i.kind === "file",
          )
        )
          return false;
        event.preventDefault();
        return true;
      },
      drop(event, view) {
        const files = images(event.dataTransfer);
        if (!files.length) return false;
        event.preventDefault();
        const pos =
          view.posAtCoords({ x: event.clientX, y: event.clientY }) ??
          view.state.selection.main.head;
        view.focus();
        void insertImages(view, sheet, files, pos);
        return true;
      },
    }),
  ];
}
export function pickImages(view: EditorView, sheet: Sheet) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = types;
  input.multiple = true;
  input.onchange = () => {
    if (input.files?.length && sheet.doc.views.has(view))
      void insertImages(view, sheet, Array.from(input.files));
  };
  input.click();
}
