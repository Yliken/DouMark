export interface MenuCommand {
  label: string;
  run: () => void;
  shortcut?: string;
  enabled?: () => boolean;
  checked?: () => boolean;
  radio?: boolean;
}
export interface MenuGroup {
  label: string;
  key: string;
  items: (MenuCommand | null)[]; // null separates related sets of commands.
}

export function mountMenubar(
  bar: HTMLElement,
  groups: MenuGroup[],
  returnToPaper: () => void,
) {
  let open = -1;
  let hoveredOpen = false;
  let origin: HTMLElement | null = null;
  const headers: HTMLButtonElement[] = [];
  const panel = document.createElement("div");
  panel.id = "command-menu";
  panel.setAttribute("role", "menu");
  panel.hidden = true;

  function close(restore: boolean) {
    if (open < 0) return;
    headers[open].setAttribute("aria-expanded", "false");
    panel.hidden = true;
    open = -1;
    if (restore) {
      if (
        origin?.isConnected &&
        !bar.contains(origin) &&
        origin !== document.body
      )
        origin.focus({ preventScroll: true });
      else returnToPaper();
    }
    origin = null;
  }
  function tabStop(index: number) {
    headers.forEach((h, i) => {
      h.tabIndex = i === index ? 0 : -1;
    });
  }
  function show(index: number, last = false) {
    if (open < 0) origin = document.activeElement as HTMLElement | null;
    else headers[open].setAttribute("aria-expanded", "false");
    open = index;
    hoveredOpen = false;
    tabStop(index);
    const head = headers[index];
    head.setAttribute("aria-expanded", "true");
    panel.setAttribute("aria-labelledby", head.id);
    panel.replaceChildren(
      ...groups[index].items.map((cmd) => {
        if (!cmd) return document.createElement("hr");
        const item = document.createElement("button");
        item.type = "button";
        item.tabIndex = -1;
        item.setAttribute(
          "role",
          cmd.radio
            ? "menuitemradio"
            : cmd.checked
              ? "menuitemcheckbox"
              : "menuitem",
        );
        if (cmd.checked)
          item.setAttribute("aria-checked", String(cmd.checked()));
        if (cmd.enabled && !cmd.enabled())
          item.setAttribute("aria-disabled", "true");
        item.textContent = cmd.label;
        if (cmd.shortcut) {
          const keys = document.createElement("kbd");
          keys.textContent = cmd.shortcut;
          keys.setAttribute("aria-hidden", "true");
          item.append(keys);
        }
        item.onclick = () => {
          if (item.getAttribute("aria-disabled") === "true") return;
          close(true);
          cmd.run();
        };
        return item;
      }),
    );
    panel.hidden = false;
    panel.style.left =
      Math.max(
        2,
        Math.min(
          head.offsetLeft,
          document.documentElement.clientWidth - panel.offsetWidth - 2,
        ),
      ) + "px";
    const items = panel.querySelectorAll("button");
    items[last ? items.length - 1 : 0].focus();
  }
  groups.forEach((group, i) => {
    const head = document.createElement("button");
    head.type = "button";
    head.id = "menu-" + group.key;
    head.setAttribute("role", "menuitem");
    head.setAttribute("aria-haspopup", "menu");
    head.setAttribute("aria-expanded", "false");
    head.setAttribute("aria-controls", panel.id);
    head.setAttribute("aria-keyshortcuts", "Alt+" + group.key);
    head.textContent = group.label;
    head.title = `${group.label} (Alt+${group.key})`;
    head.onmousedown = (e) => e.preventDefault(); // Remember the origin before focus moves to the menu.
    head.onclick = () => {
      if (open === i && !hoveredOpen) close(true);
      else show(i);
    };
    head.onpointerenter = (e) => {
      if (e.pointerType === "mouse" && open >= 0 && open !== i) {
        show(i);
        hoveredOpen = true;
      }
    };
    headers.push(head);
    bar.append(head);
  });
  tabStop(0);
  bar.append(panel);

  document.addEventListener("keydown", (e) => {
    if (
      e.isComposing ||
      e.keyCode === 229 ||
      document.querySelector("dialog[open]")
    )
      return;
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      const i = groups.findIndex((g) => g.key === e.key.toUpperCase());
      if (i >= 0) {
        e.preventDefault();
        show(i);
        return;
      }
    }
    const header = headers.indexOf(document.activeElement as HTMLButtonElement);
    if (open < 0 && header < 0) return;
    if (e.key === "Escape" && open >= 0) {
      e.preventDefault();
      close(true);
      return;
    }
    if (e.key === "Tab" && open >= 0) {
      headers[open].focus();
      close(false);
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const i =
        ((open >= 0 ? open : header) +
          (e.key === "ArrowRight" ? 1 : -1) +
          groups.length) %
        groups.length;
      if (open >= 0) show(i);
      else {
        tabStop(i);
        headers[i].focus();
      }
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (open < 0) show(header, e.key === "ArrowUp");
      else {
        const items = Array.from(panel.querySelectorAll("button"));
        const i = items.indexOf(document.activeElement as HTMLButtonElement);
        items[
          (i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length
        ].focus();
      }
    }
  });
  document.addEventListener("pointerdown", (e) => {
    if (!bar.contains(e.target as Node)) close(false);
  });
  document.addEventListener("focusin", (e) => {
    if (!bar.contains(e.target as Node)) close(false);
  });
  window.addEventListener("resize", () => close(true));
  window.addEventListener("blur", () => close(false));
}
