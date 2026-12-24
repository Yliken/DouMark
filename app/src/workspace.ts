import { Paper } from "./editor";
import { Sheet, Recovery, loadSheet, message, type Snapshot } from "./files";
import { button, el } from "./dom";
export type Side = "current" | "right" | "below";
type Position = { anchor: number; head: number; top: number; source: boolean };
type Tab = {
  sheet: Sheet;
  paper: Paper;
  node: HTMLElement;
  title: HTMLElement;
};
interface Session {
  docs: Snapshot[];
  panes: ({ index: number } & Position)[];
  active: number;
  axis: Side;
  root: string | null;
  sidebar: boolean;
}
export class Workspace {
  sheets = new Set<Sheet>();
  panes: Tab[] = [];
  active!: Tab;
  axis: Side = "right";
  root: string | null = null;
  private positions = new WeakMap<Sheet, Position>();
  private intents = 0;
  onRender = () => {};
  onRoot = (_: string) => {};
  onSheets = () => {};
  recovery = new Recovery<Session | Snapshot[]>(() => this.capture());
  constructor() {
    this.show(new Sheet());
  }
  position(p: Tab): Position {
    const range = p.paper.view.state.selection.main;
    return {
      anchor: range.anchor,
      head: range.head,
      top: p.paper.view.scrollDOM.scrollTop,
      source: p.paper.source,
    };
  }
  private mount(s: Sheet, node: HTMLElement, pos?: Position) {
    const title = document.createElement("span"),
      h = document.createElement("h2"),
      parent = document.createElement("div");
    parent.className = "editor";
    node.className = "paper";
    const close = button("×", () => this.close(tab), "关闭此稿纸");
    close.setAttribute("aria-label", "关闭此稿纸");
    h.append(title, close);
    node.replaceChildren(h, parent);
    const paper = new Paper(s.doc, parent),
      tab = { sheet: s, paper, node, title };
    parent.addEventListener("focusin", () => this.focus(tab, false));
    node.onpointerdown = () => this.focus(tab, false);
    if (pos) {
      paper.setSource(pos.source);
      const len = s.doc.state.doc.length;
      paper.view.dispatch({
        selection: {
          anchor: Math.min(pos.anchor, len),
          head: Math.min(pos.head, len),
        },
      });
      paper.view.scrollDOM.scrollTop = pos.top;
      requestAnimationFrame(() => {
        if (this.panes.includes(tab)) paper.view.scrollDOM.scrollTop = pos.top;
      });
    }
    return tab;
  }
  private unmount(p: Tab) {
    this.positions.set(p.sheet, this.position(p));
    p.paper.destroy();
  }
  private register(s: Sheet) {
    this.sheets.add(s);
    s.doc.onChange = () => {
      s.scheduleAutoSave();
      this.render();
      this.recovery.schedule();
    };
  }
  show(s: Sheet, side: Side = "current", pos?: Position) {
    ++this.intents;
    this.register(s);
    let index =
      side === "current" ? Math.max(this.panes.indexOf(this.active), 0) : 1;
    if (side !== "current") this.axis = side;
    let old = this.panes[index];
    if (old && old.sheet === s && side === "current" && !pos) {
      this.focus(old);
      return;
    }
    let node = old?.node;
    if (old) {
      this.unmount(old);
    } else {
      node = document.createElement("section");
      el("papers").append(node);
    }
    const tab = this.mount(s, node!, pos ?? this.positions.get(s));
    this.panes[index] = tab;
    el("papers").dataset.axis = this.axis;
    this.focus(tab);
    this.onSheets();
    this.recovery.schedule();
  }
  close(tab: Tab) {
    if (this.panes.length < 2) return;
    this.unmount(tab);
    this.panes.splice(this.panes.indexOf(tab), 1);
    tab.node.remove();
    this.focus(this.panes[0]);
    this.recovery.schedule();
  }
  focus(tab: Tab, focus = true) {
    this.active = tab;
    this.render();
    if (focus) tab.paper.view.focus();
  }
  render() {
    for (const p of this.panes) {
      p.node.classList.toggle("active", p === this.active);
      p.title.textContent = p.sheet.name;
      p.paper.setLocation(p.sheet.path);
    }
    const { sheet: s, paper: p } = this.active;
    const status = s.saving
      ? "保存中"
      : s.autoSavePaused
        ? "自动保存暂停"
        : s.dirty
          ? "已修改"
          : s.lastSaveAutomatic
            ? "已自动保存"
            : s.path
              ? "已保存"
              : "未保存";
    el("status").textContent =
      `${s.name} · ${status}${s.path ? "" : " · 草稿自动暂存"} · ${s.doc.characters} 字`;
    el("mode").textContent = p.source
      ? "Markdown 原文 ⇄ 排版编辑"
      : "排版编辑 ⇄ Markdown 原文";
    el("mode").setAttribute("aria-pressed", String(p.source));
    el("folder-name").textContent = this.root?.split(/[\\/]/).pop() || "文档";
    this.onRender();
  }
  async open(path: string, side: Side = "current") {
    const id = ++this.intents,
      key = (p: string) =>
        navigator.userAgent.includes("Windows") ? p.toLowerCase() : p;
    const known = [...this.sheets].find(
        (s) => s.path && key(s.path) === key(path),
      ),
      s = known ?? (await loadSheet(path));
    if (id === this.intents) this.show(s, side);
  }
  get sidebarVisible() {
    return !el("sidebar").inert;
  }
  setSidebar(visible: boolean) {
    const sidebar = el("sidebar");
    if (!visible && sidebar.contains(document.activeElement))
      this.active.paper.view.focus();
    sidebar.inert = !visible;
    el("toggle").setAttribute("aria-expanded", String(visible));
  }
  toggleMode() {
    const p = this.active.paper;
    p.setSource(!p.source, true);
    p.view.focus();
    this.render();
    this.recovery.schedule();
  }
  private capture(): Session {
    const list = [...this.sheets];
    return {
      docs: list.map((s) => s.snapshot()),
      panes: this.panes.map((p) => ({
        ...this.position(p),
        index: list.indexOf(p.sheet),
      })),
      active: this.panes.indexOf(this.active),
      axis: this.axis,
      root: this.root,
      sidebar: this.sidebarVisible,
    };
  }
  async restore() {
    const initial = this.active,
      items = await this.recovery.read();
    if (items) {
      const session = Array.isArray(items) ? null : items;
      const docs = (session?.docs ?? (items as Snapshot[])).map(
        (d) => new Sheet(d.path, d.text, d.expected),
      );
      docs.forEach((d) => this.register(d));
      if (initial === this.active && !initial.sheet.dirty && docs.length) {
        this.sheets.delete(initial.sheet);
        if (session?.panes.length) {
          session.panes
            .slice(0, 2)
            .forEach((p, i) =>
              this.show(docs[p.index], i === 0 ? "current" : session.axis, p),
            );
          this.focus(this.panes[session.active] ?? this.panes[0]);
        } else this.show(docs[0]);
      }
      if (session) {
        if (session.root) this.onRoot(session.root);
        this.setSidebar(session.sidebar);
      }
      this.onSheets();
    }
    this.recovery.ready = true;
    for (const sheet of this.sheets) sheet.scheduleAutoSave();
    await this.recovery.protectClose(async () => {
      await Promise.all([...this.sheets].map((s) => s.flushAutoSave()));
    });
    this.recovery.schedule();
  }
}
