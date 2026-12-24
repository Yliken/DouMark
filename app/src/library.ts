import { bindMenu } from "./context-menu";
﻿import { Workspace, type Side } from "./workspace";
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
  markdown: "M2 4h16v12H2z M4.5 12.5v-5l2.6 3 2.6-3v5 M14 7.5v5m-2-2 2 2 2-2",
  text: "M4 2h8l4 4v12H4z M12 2v4h4 M7 10h6m-6 3h5",
};
function treeIcon(kind: keyof typeof paths) {
  const svg = icon(paths[kind]);
  svg.classList.add("tree-icon", `tree-${kind}`);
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
  private selectedFolder = "";
  private draft?: HTMLFormElement;
  constructor(private ws: Workspace) {
    ws.onRoot = (root) => this.folder(root);
    ws.onRender = () => {
      const path = ws.active.sheet.path;
      if (this.activePath === path) return;
      this.activePath = path;
      for (const row of el("tree").querySelectorAll<HTMLElement>(".entry"))
        this.highlight(row, row.dataset.path === path);
    };
    bindMenu(el("sidebar"), () => ws.root ? this.creationActions(ws.root) : [], el("root-toggle"));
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
      this.selectFolder(ws.root ?? "");
      el("tree").hidden = !el("tree").hidden;
      el("root-toggle").setAttribute(
        "aria-expanded",
        String(!el("tree").hidden),
      );
    };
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
  private selectFolder(path: string) {
    this.selectedFolder = path;
    for (const group of el("tree").querySelectorAll("details"))
      group.toggleAttribute("data-target", group.dataset.path === path);
  }
  private creationActions(path: string) {
    this.selectFolder(path);
    return [
      { label: "新建文档", run: () => this.create(false, path) },
      { label: "新建文件夹", run: () => this.create(true, path) },
    ];
  }
  private create(dir: boolean, path = this.selectedFolder || this.ws.root): void {
    if (!path || !this.ws.root) return;
    this.draft?.remove();
    const tree = el("tree");
    const group = [...tree.querySelectorAll("details")].find(d => d.dataset.path === path);
    if (!group && path !== this.ws.root) return this.create(dir, this.ws.root);
    for (let g = group; g; g = g.parentElement?.closest("details") ?? undefined) g.open = true;
    tree.hidden = false;
    el("root-toggle").setAttribute("aria-expanded", "true");
    const host = group?.lastElementChild as HTMLElement || tree;
    const origin = group?.querySelector("summary") ?? el("root-toggle");
    const form = document.createElement("form"), input = document.createElement("input"), error = document.createElement("small");
    this.draft = form;
    form.className = "entry-draft";
    input.setAttribute("aria-label", dir ? "新文件夹名称" : "新文档名称");
    input.placeholder = dir ? "文件夹名称" : "文档名称.md";
    input.autocomplete = "off";
    error.setAttribute("role", "alert");
    form.append(input, error);
    host.prepend(form);
    input.focus();
    let pending = false;
    input.onblur = () => { if (!pending) form.remove(); };
    input.onkeydown = e => {
      if (e.isComposing || e.keyCode === 229) { if (e.key === "Enter") e.preventDefault(); return; }
      if (e.key === "Escape") { e.preventDefault(); form.remove(); origin.focus(); }
    };
    input.oninput = () => { error.textContent = ""; input.removeAttribute("aria-invalid"); };
    form.onsubmit = async e => {
      e.preventDefault();
      if (pending) return;
      pending = true;
      try {
        if (!input.value.trim()) throw Error("请输入名称");
        const result = await call<string>("create_entry", { root: path, name: input.value.trim(), dir });
        if (!form.isConnected) return;
        form.remove();
        await this.branch(path, host, this.generation);
        if (!host.isConnected) return;
        if (!dir) await this.ws.open(result);
        else {
          this.selectFolder(result);
          ([...host.querySelectorAll("details")].find(d => d.dataset.path === result)?.querySelector("summary") ?? origin).focus();
        }
      } catch (err) {
        if (!form.isConnected) { message(String(err)); return; }
        error.textContent = String(err);
        input.setAttribute("aria-invalid", "true"); input.focus();
      } finally { pending = false; }
    };
  }
  folder(root: string) {
    ++this.generation;
    if (this.ws.root !== root) this.expanded.clear();
    this.draft?.remove();
    this.selectedFolder = root;
    el("root-head").hidden = false;
    el("tree").hidden = false;
    el("root-toggle").setAttribute("aria-expanded", "true");
    this.ws.root = root;
    this.ws.setSidebar(true);
    this.ws.render();
    this.ws.recovery.schedule();
    void this.branch(root, el("tree"), this.generation);
  }
  private row(name: string, path: string, parent: string, open: (side: Side) => void) {
    const row = document.createElement("div");
    row.className = "entry";
    const item = button("", () => { this.selectFolder(parent); open("current"); }, path);
    bindMenu(item, () => [
      { label: "打开", run: () => open("current") },
      { label: "在右侧打开", run: () => open("right") },
      { label: "在下方打开", run: () => open("below") }, null,
      ...this.creationActions(parent),
    ]);
    item.append(
      treeIcon(/\.(md|markdown|mdown)$/i.test(name) ? "markdown" : "text"),
      treeLabel(name),
    );
    row.append(item);
    row.dataset.path = path;
    this.highlight(row, path === this.ws.active.sheet.path);
    return row;
  }
  private async branch(path: string, host: HTMLElement, version: number) {
    // Keep the inline naming field independent of asynchronous folder listings.
    const list = document.createElement("div");
    list.className = "branch-list";
    for (const child of [...host.children]) if (child !== this.draft) child.remove();
    host.append(list);
    list.textContent = "正在读取…";
    try {
      const rows = await call<Entry[]>("list_folder", { path });
      if (version !== this.generation || !list.isConnected) return;
      list.replaceChildren();
      let n = 0;
      const batch = () => {
        for (const item of rows.slice(n, n + 80)) {
          if (item.dir) {
            const group = document.createElement("details"),
              label = document.createElement("summary"),
              children = document.createElement("div");
            label.title = item.path;
            group.dataset.path = item.path;
            group.toggleAttribute("data-target", this.selectedFolder === item.path);
            label.append(treeLabel(item.name));
            label.onclick = () => this.selectFolder(item.path);
            bindMenu(label, () => this.creationActions(item.path));
            group.append(label, children);
            group.open = this.expanded.has(item.path);
            group.ontoggle = () => {
              if (!group.isConnected || version !== this.generation) return;
              if (group.open) this.expanded.add(item.path);
              else this.expanded.delete(item.path);
              if (group.open && !children.querySelector(":scope > .branch-list"))
                void this.branch(item.path, children, version);
            };
            list.append(group);
          } else
            list.append(
              this.row(item.name, item.path, path, (side) =>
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
          list.append(more);
        }
      };
      batch();
      if (!rows.length) list.textContent = "空文件夹";
    } catch (e) {
      list.textContent = String(e);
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
