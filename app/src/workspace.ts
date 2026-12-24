import { editorMenu } from "./editor-menu";
import { Paper } from "./editor";
import { Sheet, Recovery, loadSheet, message, type Snapshot } from "./files";
import { imageInput } from "./images";
import { el } from "./dom";
export type Side = "current" | "right" | "below";
type Position = { anchor: number; head: number; top: number; source: boolean };
type Tab = {
  sheet: Sheet;
  paper: Paper;
  node: HTMLElement;
  title: HTMLElement;
  mode: HTMLButtonElement;
  count: HTMLButtonElement;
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
    node.className = "paper";
    node.replaceChildren(
      el<HTMLTemplateElement>("paper-frame").content.cloneNode(true),
    );
    const title = node.querySelector("h2")!,
      parent = node.querySelector<HTMLElement>(".editor")!,
      mode = node.querySelector<HTMLButtonElement>(".paper-mode")!,
      count = node.querySelector<HTMLButtonElement>(".paper-count")!,
      paper = new Paper(s.doc, parent, imageInput(s)),
      tab = { sheet: s, paper, node, title, mode, count };
    node.querySelector<HTMLButtonElement>(".paper-close")!.onclick = () =>
      this.close(tab);
    editorMenu(paper.view, s);
    mode.onmousedown = (event) => event.preventDefault();
    mode.onclick = () => this.toggleMode(tab);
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
      p.mode.setAttribute("aria-pressed", String(p.paper.source));
      p.mode.title = p.paper.source ? "切换到排版编辑" : "切换到 Markdown 原文";
      p.count.textContent = `${p.sheet.doc.characters} 字`;
      p.count.setAttribute("aria-label", `文档信息，${p.count.textContent}`);
    }
    const { sheet: s, count } = this.active;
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
      `${s.name} · ${status}${s.path ? "" : " · 草稿自动暂存"} · ${s.doc.characters} 字 · ${s.encoding}`;
    count.title = `${status} · 查看文档信息`;
    count.toggleAttribute("data-modified", s.dirty);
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
  toggleMode(tab = this.active) {
    tab.paper.setSource(!tab.paper.source, true);
    this.focus(tab);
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
        (d) => new Sheet(d.path, d.text, d.expected, d.encoding),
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
    }
    this.recovery.ready = true;
    for (const sheet of this.sheets) sheet.scheduleAutoSave();
    await this.recovery.protectClose(async () => {
      await Promise.all([...this.sheets].map((s) => s.flushAutoSave()));
    });
    this.recovery.schedule();
  }
}
