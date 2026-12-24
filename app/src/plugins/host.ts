import type { Workspace } from "../workspace";
import type { Sheet } from "../files";
import { message } from "../files";
import { el, button } from "../dom";
import type { Output, Invocation, Access } from "./api";
interface Installed {
  name: string;
  script: string;
  enabled: boolean;
}
const storage = "doumark.plugins.v1";
const example = `let n=0;function draw(){doumark.status('写作计数 · '+n);doumark.view({slot:'bottom',title:'写作计数',text:'已完成 '+n+' 次专注写作',controls:[{label:'记一次',command:'count'}]})};doumark.command('count','记一次','none',()=>{n++;draw()});draw()`;
class Instance {
  worker: Worker;
  busy = true;
  output?: Output;
  grants = new WeakMap<Sheet, Access>();
  nodes: HTMLElement[] = [];
  private deadline = 0;
  constructor(
    private ws: Workspace,
    readonly item: Installed,
    private stop: (error: string) => void,
    private refresh: () => void,
  ) {
    this.worker = new Worker(new URL("./worker.ts", import.meta.url), {
      type: "module",
    });
    this.worker.onerror = (e) => stop(e.message);
    this.request({ script: item.script }, () => {}, 15000);
  }
  dispose() {
    clearTimeout(this.deadline);
    this.worker.terminate();
    this.nodes.forEach((n) => n.remove());
  }
  private request(data: unknown, apply: (o: Output) => void, ms = 1600) {
    this.busy = true;
    this.deadline = window.setTimeout(() => this.stop("插件响应超时"), ms);
    this.worker.onmessage = ({ data }) => {
      clearTimeout(this.deadline);
      this.busy = false;
      try {
        if (data.error) throw Error(data.error);
        const o = data.value as Output;
        if (
          !Array.isArray(o.commands) ||
          !Array.isArray(o.panels) ||
          o.commands.some(
            (c) =>
              typeof c.id !== "string" ||
              !["none", "read", "edit"].includes(c.access),
          )
        )
          throw Error("插件接口返回无效");
        apply(o);
        this.output = o;
        this.draw();
        this.refresh();
      } catch (e) {
        this.stop(String(e));
      }
    };
    this.worker.postMessage(data);
  }
  run(id: string, value = "") {
    if (this.busy) return;
    const cmd = this.output?.commands.find((c) => c.id === id);
    if (!cmd) return;
    const { sheet, paper } = this.ws.active,
      grant = this.grants.get(sheet) ?? "none";
    if (
      cmd.access !== "none" &&
      (grant === "none" || (cmd.access === "edit" && grant !== "edit"))
    ) {
      message(
        `请在插件管理中授权「${this.item.name}」${cmd.access === "edit" ? "读写" : "读取"}当前稿纸。`,
      );
      return;
    }
    const state = sheet.doc.state,
      sel = paper.view.state.selection.main;
    const ctx: Invocation = { value };
    if (cmd.access !== "none")
      ctx.document = { text: state.doc.toString(), from: sel.from, to: sel.to };
    this.request({ id, ctx }, (o) => {
      if (!o.edit) return;
      const { from, to, insert } = o.edit;
      if (cmd.access !== "edit" || this.grants.get(sheet) !== "edit")
        throw Error("未授权的编辑");
      if (sheet.doc.state.doc !== state.doc) {
        message("稿纸已变化，未应用插件编辑。");
        return;
      }
      if (
        !Number.isInteger(from) ||
        !Number.isInteger(to) ||
        from < 0 ||
        from > to ||
        to > state.doc.length ||
        typeof insert !== "string"
      )
        throw Error("无效的编辑范围");
      sheet.doc.edit({
        changes: { from, to, insert },
        userEvent: "input.plugin",
      });
    });
  }
  private draw() {
    this.nodes.forEach((n) => n.remove());
    this.nodes = [];
    const attach = (id: string, n: HTMLElement) => {
      el(id).append(n);
      this.nodes.push(n);
    };
    const o = this.output!;
    if (o.status) {
      const s = document.createElement("span");
      s.textContent = String(o.status);
      attach("plugin-status", s);
    }
    for (const v of o.panels) {
      if (!["sidebar", "bottom", "workspace"].includes(v.slot))
        throw Error("无效面板");
      const section = document.createElement("section");
      section.className = "plugin-panel";
      const h = document.createElement("h3"),
        p = document.createElement("p");
      h.textContent = v.title;
      p.textContent = v.text;
      section.append(h, p);
      for (const c of v.controls.slice(0, 20)) {
        const input = document.createElement("input");
        if (c.input) {
          input.setAttribute("aria-label", c.label);
          section.append(input);
        }
        section.append(button(c.label, () => this.run(c.command, input.value)));
      }
      attach("plugin-" + v.slot, section);
    }
  }
}
export function initPlugins(ws: Workspace) {
  let items: Installed[] = [];
  try {
    items = JSON.parse(localStorage.getItem(storage) || "[]");
  } catch {
    message("插件配置无法读取");
  }
  const live = new Map<Installed, Instance>();
  const persist = () => localStorage.setItem(storage, JSON.stringify(items));
  const dlg = el<HTMLDialogElement>("plugins");
  const stop = (item: Installed, error = "") => {
    live.get(item)?.dispose();
    live.delete(item);
    item.enabled = false;
    persist();
    if (error) message(`${item.name} 已停用：${error}`);
    draw();
  };
  const start = (i: Installed) => {
    try {
      i.enabled = true;
      live.set(i, new Instance(ws, i, (err) => stop(i, err), draw));
      persist();
      draw();
    } catch (e) {
      stop(i, String(e));
    }
  };
  function draw() {
    const host = el("plugin-list");
    host.replaceChildren();
    for (const i of items) {
      const row = document.createElement("section"),
        title = document.createElement("strong");
      title.textContent = i.name;
      row.append(
        title,
        button(i.enabled ? "停用" : "启用", () =>
          i.enabled ? stop(i) : start(i),
        ),
      );
      const inst = live.get(i);
      if (inst?.output) {
        const grants = document.createElement("select");
        grants.setAttribute("aria-label", i.name + " 的文档权限");
        for (const [key, label] of [
          ["none", "未授权"],
          ["read", "允许读取"],
          ["edit", "允许读写"],
        ])
          grants.add(new Option(label, key));
        const sheet = ws.active.sheet;
        grants.value = inst.grants.get(sheet) ?? "none";
        grants.onchange = () => inst.grants.set(sheet, grants.value as Access);
        row.append(
          document.createTextNode("当前稿纸：" + sheet.name + " "),
          grants,
        );
        for (const c of inst.output.commands)
          row.append(
            button(c.label, () => {
              dlg.close();
              inst.run(c.id);
            }),
          );
      }
      row.append(
        button("移除", () => {
          stop(i);
          items = items.filter((x) => x !== i);
          persist();
          draw();
        }),
      );
      host.append(row);
    }
  }
  const install = (name: string, script: string) => {
    if (items.length >= 20 || script.length > 128 * 1024)
      throw Error("插件数量或大小超过上限");
    items.push({ name, script, enabled: false });
    persist();
    draw();
  };
  el("plugin-manager").onclick = () => {
    el("menu").hidePopover();
    draw();
    dlg.showModal();
  };
  el("plugin-sample").onclick = () => {
    if (!items.some((i) => i.script === example)) install("写作计数", example);
  };
  el<HTMLInputElement>("plugin-file").onchange = async (e) => {
    const input = e.target as HTMLInputElement;
    try {
      const f = input.files?.[0];
      if (f) {
        if (f.size > 128 * 1024) throw Error("插件文件过大");
        install(f.name, await f.text());
      }
    } catch (e) {
      message(String(e));
    }
    input.value = "";
  };
  for (const i of items) if (i.enabled) start(i);
  draw();
}
