import { Workspace, type Side } from "./workspace";
import { button, el } from "./dom";
import { call, message } from "./files";
interface Entry {
  name: string;
  path: string;
  dir: boolean;
}
const svgNS = "http://www.w3.org/2000/svg";
function icon(path: string) {
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", "0 0 20 20");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const d = document.createElementNS(svgNS, "path");
  d.setAttribute("d", path);
  svg.append(d);
  return svg;
}
const paths = {
  folder:
    "M2 6V4.5A1.5 1.5 0 0 1 3.5 3H8l2 2h6.5A1.5 1.5 0 0 1 18 6.5v8A1.5 1.5 0 0 1 16.5 16h-13A1.5 1.5 0 0 1 2 14.5V6Z",
  markdown: "M2 4h16v12H2z M4.5 12.5v-5l2.6 3 2.6-3v5 M14 7.5v5m-2-2 2 2 2-2",
  text: "M4 2h8l4 4v12H4z M12 2v4h4 M7 10h6m-6 3h5",
};
function treeIcon(kind: keyof typeof paths) {
  const svg = icon(paths[kind]);
  svg.classList.add("tree-icon", `tree-${kind}`);
  if (kind === "folder") {
    const open = document.createElementNS(svgNS, "path");
    open.setAttribute(
      "d",
      "M2 14V4.5A1.5 1.5 0 0 1 3.5 3H8l2 2h6v3 M2 15l2.5-7H19l-2.5 7.5a1 1 0 0 1-1 .5H3a1 1 0 0 1-1-1Z",
    );
    svg.append(open);
  }
  return svg;
}
function treeLabel(name: string) {
  const label = document.createElement("span");
  label.className = "tree-label";
  label.textContent = name;
  return label;
}
export const attempt = (f: () => Promise<unknown>) => {
  void f().catch((e) => message(String(e)));
};
export class Library {
  private generation = 0;
  private lookup = 0;
  private searchTimer = 0;
  private activePath: string | null = null;
  private expanded = new Set<string>();
  constructor(private ws: Workspace) {
    ws.onRoot = (root) => this.folder(root);
    ws.onRender = () => {
      const path = ws.active.sheet.path;
      if (this.activePath === path) return;
      this.activePath = path;
      for (const row of el("tree").querySelectorAll<HTMLElement>(".entry"))
        this.highlight(row, row.dataset.path === path);
    };
    el("root-toggle").prepend(treeIcon("folder"));
    el("empty-root").onclick = () => this.pickFolder();
    for (const [name, path, run] of [
      [
        "新建文档",
        "M10 17H4V2h8l3 3v4M9 13h8m-4-4v8",
        () => this.create(false),
      ],
      [
        "新建文件夹",
        "M9 16H2V4h6l2 2h7v3M9 13h8m-4-4v8",
        () => this.create(true),
      ],
      [
        "刷新文件树",
        "M16 8a6 6 0 1 0 0 5m0-10v5h-5",
        () => {
          if (ws.root) this.folder(ws.root);
        },
      ],
      [
        "全部折叠",
        "M6 3h11v10M3 6h11v11H3zM6 11h5",
        () => {
          this.expanded.clear();
          for (const d of el("tree").querySelectorAll("details"))
            d.open = false;
        },
      ],
    ] as const) {
      const b = button("", run, name);
      b.setAttribute("aria-label", name);
      b.append(icon(path));
      el("tree-tools").append(b);
    }
    el("root-toggle").onclick = () => {
      el("tree").hidden = !el("tree").hidden;
      el("root-toggle").setAttribute(
        "aria-expanded",
        String(!el("tree").hidden),
      );
    };
    el("cancel-entry").onclick = () =>
      el<HTMLDialogElement>("new-entry").close();
    el("toggle").onclick = () => this.toggleSidebar();
    el("query").oninput = () => {
      ++this.lookup;
      clearTimeout(this.searchTimer);
      this.searchTimer = window.setTimeout(() => this.search(), 160);
    };
  }
  toggleSidebar() {
    this.ws.setSidebar(!this.ws.sidebarVisible);
    this.ws.recovery.schedule();
  }
  pickFolder() {
    attempt(async () => {
      const root = await call<string | null>("pick_folder");
      if (root) this.folder(root);
    });
  }
  find() {
    el<HTMLDialogElement>("search").showModal();
    el("query").focus();
    this.search();
  }
  private highlight(row: HTMLElement, current: boolean) {
    if (current) row.firstElementChild!.setAttribute("aria-current", "page");
    else row.firstElementChild!.removeAttribute("aria-current");
  }
  private create(dir: boolean) {
    const root = this.ws.root;
    if (!root) return;
    const dialog = el<HTMLDialogElement>("new-entry"),
      input = el<HTMLInputElement>("entry-name");
    el("new-entry-title").textContent =
      (dir ? "新建文件夹" : "新建文档") + " · " + el("folder-name").textContent;
    input.value = "";
    el("new-entry-form").onsubmit = (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) return;
      dialog.close();
      attempt(async () => {
        const path = await call<string>("create_entry", { root, name, dir });
        if (this.ws.root !== root) return;
        this.folder(root);
        if (!dir) await this.ws.open(path);
      });
    };
    dialog.showModal();
    input.focus();
  }
  folder(root: string) {
    ++this.generation;
    if (this.ws.root !== root) this.expanded.clear();
    el("root-head").hidden = false;
    el("tree").hidden = false;
    el("root-toggle").setAttribute("aria-expanded", "true");
    this.ws.root = root;
    this.ws.setSidebar(true);
    this.ws.render();
    this.ws.recovery.schedule();
    void this.branch(root, el("tree"), this.generation);
  }
  private row(name: string, path: string, open: (side: Side) => void) {
    const row = document.createElement("div");
    row.className = "entry";
    const menu = document.createElement("div");
    menu.className = "entry-menu";
    menu.hidden = true;
    const choose = (s: Side) => {
      menu.hidden = true;
      open(s);
    };
    const options = button(
      "⋯",
      () => {
        menu.hidden = !menu.hidden;
      },
      "文档项菜单",
    );
    options.setAttribute("aria-label", `${name} 的菜单`);
    menu.append(
      button("在右侧打开", () => choose("right")),
      button("在下方打开", () => choose("below")),
    );
    const item = button("", () => choose("current"), path);
    item.append(
      treeIcon(/\.(md|markdown|mdown)$/i.test(name) ? "markdown" : "text"),
      treeLabel(name),
    );
    row.append(item, options, menu);
    row.dataset.path = path;
    this.highlight(row, path === this.ws.active.sheet.path);
    row.oncontextmenu = (e) => {
      e.preventDefault();
      menu.hidden = false;
    };
    return row;
  }
  private async branch(path: string, host: HTMLElement, version: number) {
    host.textContent = "正在读取…";
    try {
      const rows = await call<Entry[]>("list_folder", { path });
      if (version !== this.generation || !host.isConnected) return;
      host.replaceChildren();
      let n = 0;
      const batch = () => {
        for (const item of rows.slice(n, n + 80)) {
          if (item.dir) {
            const group = document.createElement("details"),
              label = document.createElement("summary"),
              children = document.createElement("div");
            label.title = item.path;
            label.append(treeIcon("folder"), treeLabel(item.name));
            group.append(label, children);
            group.open = this.expanded.has(item.path);
            group.ontoggle = () => {
              if (!group.isConnected || version !== this.generation) return;
              if (group.open) this.expanded.add(item.path);
              else this.expanded.delete(item.path);
              if (group.open && !children.childNodes.length)
                void this.branch(item.path, children, version);
            };
            host.append(group);
          } else
            host.append(
              this.row(item.name, item.path, (side) =>
                attempt(() => this.ws.open(item.path, side)),
              ),
            );
        }
        n += 80;
        if (n < rows.length) {
          const more = button(
            `再显示 ${Math.min(80, rows.length - n)} 项`,
            () => {
              more.remove();
              batch();
            },
          );
          host.append(more);
        }
      };
      batch();
      if (!rows.length) host.textContent = "没有 Markdown 文档";
    } catch (e) {
      host.textContent = String(e);
    }
  }
  private search() {
    const id = ++this.lookup;
    attempt(async () => {
      const q = el<HTMLInputElement>("query").value.trim().toLowerCase(),
        results = el("results");
      results.replaceChildren();
      const dialog = el<HTMLDialogElement>("search");
      for (const s of this.ws.sheets) {
        if (s.name.toLowerCase().includes(q))
          results.append(
            button(s.name, () => {
              dialog.close();
              this.ws.show(s);
            }),
          );
      }
      if (this.ws.root && q) {
        const hits = await call<Entry[]>("find_documents", {
          path: this.ws.root,
          query: q,
        });
        if (id !== this.lookup) return;
        for (const e of hits)
          results.append(
            button(e.path, () => {
              dialog.close();
              attempt(() => this.ws.open(e.path));
            }),
          );
      }
      if (!results.childNodes.length) results.textContent = "没有匹配的文档";
    });
  }
}
