import { Workspace, type Side } from "./workspace";
import { button, el } from "./dom";
import { call, message } from "./files";
interface Entry {
  name: string;
  path: string;
  dir: boolean;
}
export const attempt = (f: () => Promise<unknown>) => {
  void f().catch((e) => message(String(e)));
};
export class Library {
  private generation = 0;
  private lookup = 0;
  private searchTimer = 0;
  constructor(private ws: Workspace) {
    ws.onRoot = (root) => this.folder(root);
    ws.onSheets = () => this.recent();
    this.recent();
    el("toggle").onclick = () => {
      el("sidebar").hidden = !el("sidebar").hidden;
      ws.recovery.schedule();
    };
    el("folder").onclick = () =>
      attempt(async () => {
        const root = await call<string | null>("pick_folder");
        if (root) this.folder(root);
      });
    el("find").onclick = () => {
      el<HTMLDialogElement>("search").showModal();
      el("query").focus();
      this.search();
    };
    el("query").oninput = () => {
      ++this.lookup;
      clearTimeout(this.searchTimer);
      this.searchTimer = window.setTimeout(() => this.search(), 160);
    };
  }
  recent() {
    el("recent").replaceChildren(
      ...[...this.ws.sheets].map((s) =>
        this.row(s.name, s.path || "未命名草稿", (side) =>
          this.ws.show(s, side),
        ),
      ),
    );
  }
  folder(root: string) {
    ++this.generation;
    this.ws.root = root;
    el("sidebar").hidden = false;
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
    row.append(
      button(name, () => choose("current"), path),
      options,
      menu,
    );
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
            label.textContent = item.name;
            group.append(label, children);
            group.ontoggle = () => {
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
