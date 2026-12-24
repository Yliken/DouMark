import "./style.css";
import { Paper } from "./editor";
import {
  Sheet,
  Recovery,
  call,
  loadSheet,
  message,
  type Snapshot,
} from "./files";
let sheet = new Sheet(),
  paper: Paper;
const recovered: Sheet[] = [];
const recovery = new Recovery(() =>
  [sheet, ...recovered].map((s) => s.snapshot()),
);
function render() {
  document.querySelector("h2")!.textContent = sheet.name;
  document.querySelector("#status")!.textContent =
    `${sheet.name} · ${sheet.saving ? "保存中" : sheet.dirty ? "已修改" : sheet.path ? "已保存" : "未保存"} · ${sheet.doc.state.doc.length} 字`;
  document
    .querySelector("#mode")!
    .setAttribute("aria-pressed", String(paper.source));
}
function mount(s: Sheet) {
  paper?.destroy();
  sheet = s;
  paper = new Paper(s.doc, document.querySelector(".editor")!);
  s.doc.onChange = () => {
    render();
    recovery.schedule();
  };
  render();
  paper.view.focus();
}
async function open() {
  const path = await call<string | null>("pick_file");
  if (!path) return;
  const next = await loadSheet(path);
  if (sheet.dirty || (!sheet.path && sheet.doc.state.doc.length))
    recovered.push(sheet);
  mount(next);
  recovery.schedule();
}
function action(f: () => Promise<unknown>) {
  void f().catch((e) => message(String(e)));
}
document.querySelector("#open")!.addEventListener("click", () => action(open));
document
  .querySelector("#save")!
  .addEventListener("click", () => action(() => sheet.save()));
document
  .querySelector("#copy")!
  .addEventListener("click", () => action(() => sheet.save(true)));
addEventListener("keydown", (e) => {
  if (e.isComposing || !(e.ctrlKey || e.metaKey)) return;
  if (e.key.toLowerCase() === "s") {
    e.preventDefault();
    action(() => sheet.save(e.shiftKey));
  }
  if (e.key.toLowerCase() === "o") {
    e.preventDefault();
    action(open);
  }
});
document.querySelector("#mode")!.addEventListener("click", () => {
  paper.setSource(!paper.source);
  paper.view.focus();
  render();
});
mount(sheet);
action(async () => {
  const items = (await recovery.read()) as Snapshot[] | null;
  if (items) {
    const sheets = items.map((s) => new Sheet(s.path, s.text, s.expected));
    if (!sheet.dirty && sheets[0]) mount(sheets.shift()!);
    recovered.push(...sheets);
  }
  recovery.ready = true;
  await recovery.protectClose();
  recovery.schedule();
});
