import { button } from "./dom";

type Action = { label: string; run: () => void; disabled?: boolean };
let dismiss: ((restore: boolean) => void) | undefined;

/** One transient menu for mouse, Menu key and Shift+F10. */
export function bindMenu(
  target: HTMLElement,
  actions: (event?: MouseEvent) => (Action | null)[],
  origin: HTMLElement = target,
) {
  const open = (event?: MouseEvent) => {
    dismiss?.(false);
    const entries = actions(event);
    if (!entries.length) return;
    const menu = document.createElement("div");
    menu.className = "context-menu";
    menu.setAttribute("role", "menu");
    const life = new AbortController();
    const close = (restore: boolean) => {
      life.abort(); menu.remove(); dismiss = undefined;
      if (restore && origin.isConnected) origin.focus({ preventScroll: true });
    };
    dismiss = close;
    for (const action of entries) {
      if (!action) { menu.append(document.createElement("hr")); continue; }
      const item = button(action.label, () => { close(true); action.run(); });
      item.setAttribute("role", "menuitem");
      item.disabled = !!action.disabled;
      menu.append(item);
    }
    document.body.append(menu);
    const rect = origin.getBoundingClientRect();
    const x = event?.clientX ?? rect.left + 10, y = event?.clientY ?? rect.top + 14;
    menu.style.left = Math.max(4, Math.min(x, innerWidth - menu.offsetWidth - 4)) + "px";
    menu.style.top = Math.max(4, Math.min(y, innerHeight - menu.offsetHeight - 4)) + "px";
    const items = [...menu.querySelectorAll<HTMLButtonElement>("button:enabled")];
    items[0]?.focus();
    menu.onkeydown = e => {
      if (e.key === "Escape" || e.key === "Tab") { close(true); }
      else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
        const i = items.indexOf(document.activeElement as HTMLButtonElement);
        items[e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 :
          (i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
      } else return;
      e.preventDefault(); e.stopPropagation();
    };
    const outside = (e: Event) => { if (!menu.contains(e.target as Node)) close(false); };
    for (const type of ["pointerdown", "focusin"]) document.addEventListener(type, outside, { capture: true, signal: life.signal });
    window.addEventListener("blur", () => close(false), { signal: life.signal });
    window.addEventListener("resize", () => close(true), { signal: life.signal });
  };
  target.addEventListener("contextmenu", e => {
    if ((e.target as HTMLElement).closest("input,textarea")) return;
    e.preventDefault(); e.stopPropagation(); open(e);
  });
  target.addEventListener("keydown", e => {
    if (e.key !== "ContextMenu" && !(e.key === "F10" && e.shiftKey)) return;
    if ((e.target as HTMLElement).closest("input,textarea")) return;
    e.preventDefault(); e.stopPropagation(); open();
  });
}
