import { selectAll, redoDepth, undoDepth } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import { bindMenu } from "./context-menu";
import { message, type Sheet } from "./files";
import { format } from "./markup";
import { pickImages, insertImages } from "./images";

async function paste(view: EditorView, sheet: Sheet) {
  const { doc, selection } = view.state;
  try {
    const items = await navigator.clipboard.read();
    const files: File[] = [];
    let text = "";
    for (const item of items) {
      const mime = item.types.find(t => /^image\/(png|jpeg|webp|gif)$/.test(t));
      if (mime) files.push(new File([await item.getType(mime)], `剪贴板.${mime.slice(6)}`, {type: mime}));
      else if (item.types.includes("text/plain")) text += await (await item.getType("text/plain")).text();
    }
    if (!sheet.doc.views.has(view) || view.state.doc !== doc || !view.state.selection.eq(selection)) return;
    if (files.length) await insertImages(view, sheet, files);
    else if (text) view.dispatch(view.state.replaceSelection(text), { userEvent: "input.paste" });
  } catch { message("无法读取剪贴板，请使用 Ctrl+V 粘贴。"); }
}
export function editorMenu(view: EditorView, sheet: Sheet) {
  // Chromium can move the selection before dispatching contextmenu.
  view.contentDOM.addEventListener("mousedown", e => { if (e.button === 2) e.preventDefault(); }, true);
  bindMenu(view.dom, e => {
    const range = view.state.selection.main;
    const pos = e && view.posAtCoords({ x: e.clientX, y: e.clientY });
    if (pos != null && (pos < range.from || pos > range.to)) view.dispatch({selection: {anchor: pos}});
    const empty = view.state.selection.main.empty;
    return [
      { label: "撤销", disabled: !undoDepth(sheet.doc.state), run: () => sheet.doc.travel(view, false) },
      { label: "重做", disabled: !redoDepth(sheet.doc.state), run: () => sheet.doc.travel(view, true) }, null,
      { label: "剪切", disabled: empty, run: () => document.execCommand("cut") },
      { label: "复制", disabled: empty, run: () => document.execCommand("copy") },
      { label: "粘贴", run: () => void paste(view, sheet) },
      { label: "全选正文", run: () => selectAll(view) }, null,
      { label: "加粗", disabled: empty, run: () => format(view, "**") },
      { label: "斜体", disabled: empty, run: () => format(view, "*") },
      { label: "插入链接…", disabled: empty, run: () => format(view, "link") },
      { label: "插入图片…", run: () => pickImages(view, sheet) },
    ];
  }, view.contentDOM);
}
