import { el } from "./dom";

export function initSidebarSize() {
  const side = el("sidebar"),
    edge = el("sidebar-edge"),
    content = side.firstElementChild as HTMLElement;
  const key = "doumark.sidebarWidth";
  const preferred = Number(localStorage.getItem(key));
  if (preferred > 0 && Number.isFinite(preferred))
    side.style.setProperty("--preferred-width", `${preferred}px`);
  const max = () => Math.round(Math.min(560, innerWidth * 0.55));
  const set = (n: number) =>
    side.style.setProperty(
      "--preferred-width",
      `${Math.max(156, Math.min(max(), Math.round(n)))}px`,
    );
  const save = () => localStorage.setItem(key, String(content.offsetWidth));
  function sync() {
    edge.setAttribute("aria-valuemin", "156");
    edge.setAttribute("aria-valuemax", String(max()));
    edge.setAttribute("aria-valuenow", String(content.offsetWidth));
  }
  new ResizeObserver(sync).observe(content);
  window.addEventListener("resize", sync);
  let offset = 0;
  edge.onpointerdown = (e) => {
    if (e.button !== 0 || !e.isPrimary) return;
    offset = side.getBoundingClientRect().right - e.clientX;
    side.dataset.resizing = "";
    edge.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  edge.onpointermove = (e) => {
    if (edge.hasPointerCapture(e.pointerId))
      set(e.clientX - side.offsetLeft + offset);
  };
  edge.onlostpointercapture = () => {
    delete side.dataset.resizing;
    save();
  };
  edge.ondblclick = () => {
    side.style.removeProperty("--preferred-width");
    localStorage.removeItem(key);
  };
  edge.onkeydown = (e) => {
    const dir = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!dir && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    set(
      dir
        ? content.offsetWidth + dir * (e.shiftKey ? 40 : 10)
        : e.key === "Home"
          ? 156
          : max(),
    );
    save();
  };
}
