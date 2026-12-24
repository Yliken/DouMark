import "./style.css";
import { Manuscript } from "./document";
import { Paper } from "./editor";
const doc = new Manuscript(),
  paper = new Paper(doc, document.querySelector(".editor")!);
function status() {
  document.querySelector("#status")!.textContent =
    `未命名 · ${doc.dirty ? "已修改" : "未保存"} · ${doc.state.doc.length} 字`;
  document
    .querySelector("#mode")!
    .setAttribute("aria-pressed", String(paper.source));
}
document.querySelector("#mode")!.addEventListener("click", () => {
  paper.setSource(!paper.source);
  paper.view.focus();
  status();
});
doc.onChange = status;
status();
paper.view.focus();
