import { el } from "./dom";
import { native } from "./files";
import { attempt } from "./library";

export async function initTitlebar() {
  if (!native) return;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  const win = getCurrentWindow();
  const max = el<HTMLButtonElement>("window-max");
  const syncMaximized = async () => {
    const maximized = await win.isMaximized();
    max.dataset.maximized = String(maximized);
    max.title = maximized ? "还原" : "最大化";
    max.setAttribute("aria-label", max.title);
  };
  el("window-min").onclick = () => attempt(() => win.minimize());
  max.onclick = () => attempt(() => win.toggleMaximize());
  // Request a normal close so the existing draft-flush handler can veto it.
  el("window-close").onclick = () => attempt(() => win.close());
  el("window-controls").hidden = false;
  document.documentElement.classList.add("desktop-frame");
  await win.onResized(() => attempt(syncMaximized));
  await syncMaximized();
}
