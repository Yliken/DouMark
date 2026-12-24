import "./style.css";
import "./titlebar.css";
import { Workspace } from "./workspace";
import { Library, attempt } from "./library";
import { Sheet, call } from "./files";
import { el } from "./dom";
import { initTitlebar } from "./titlebar";
const ws = new Workspace();
performance.mark("doumark:editable");
new Library(ws);
attempt(initTitlebar);
const open = async () => {
  const path = await call<string | null>("pick_file");
  if (path) await ws.open(path);
};
const actions: Record<string, () => void> = {
  open: () => attempt(open),
  save: () => attempt(() => ws.active.sheet.save()),
  copy: () => attempt(() => ws.active.sheet.save(true)),
  new: () => ws.show(new Sheet()),
  right: () => ws.show(ws.active.sheet, "right"),
  below: () => ws.show(ws.active.sheet, "below"),
  mode: () => ws.toggleMode(),
};
for (const [key, fn] of Object.entries(actions))
  el(key).onclick = () => {
    el("menu").hidePopover();
    fn();
  };
addEventListener("keydown", (e) => {
  if (e.isComposing || !(e.ctrlKey || e.metaKey)) return;
  const key = e.key.toLowerCase();
  if (key === "s" || key === "o") {
    e.preventDefault();
    actions[key === "s" ? (e.shiftKey ? "copy" : "save") : "open"]();
  }
});
attempt(() => ws.restore());
import { initThemes } from "./theme";
initThemes();
requestAnimationFrame(() =>
  setTimeout(
    () =>
      attempt(async () => {
        const { initPlugins } = await import("./plugins/host");
        initPlugins(ws);
      }),
    0,
  ),
);
