import { invoke, isTauri } from "@tauri-apps/api/core";
import { Manuscript } from "./document";
export const native = isTauri();
export const message = (s: string) => {
  const el = document.getElementById("notice")!;
  el.textContent = s;
  el.hidden = !s;
};
export function call<T>(
  cmd: string,
  args?: Record<string, unknown>,
): Promise<T> {
  return native
    ? invoke(cmd, args)
    : Promise.reject(new Error("本地文件操作请使用 DouMark 桌面窗口。"));
}
export interface Snapshot {
  path: string | null;
  text: string;
  expected: string | null;
}
export class Sheet {
  doc: Manuscript;
  saving = false;
  recoveredDirty: boolean;
  constructor(
    public path: string | null = null,
    text = "",
    public expected: string | null = path ? text : null,
  ) {
    this.doc = new Manuscript(text);
    this.recoveredDirty = path !== null && text !== expected;
  }
  get name() {
    return this.path?.split(/[\\/]/).pop() || "未命名";
  }
  get dirty() {
    return this.recoveredDirty || this.doc.dirty;
  }
  snapshot(): Snapshot {
    return {
      path: this.path,
      text: this.doc.serialize(),
      expected: this.expected,
    };
  }
  async save(copy = false) {
    if (this.saving) return;
    this.saving = true;
    this.doc.onChange();
    const state = this.doc.state,
      text = this.doc.serialize(state);
    try {
      const path = await call<string | null>("save_document", {
        path: copy ? null : this.path,
        text,
        expected: copy ? null : this.expected,
      });
      if (path !== null) {
        this.path = path;
        this.expected = text;
        this.recoveredDirty = false;
        this.doc.markSaved(state);
        message("");
      }
    } finally {
      this.saving = false;
      this.doc.onChange();
    }
  }
}
export async function loadSheet(path: string) {
  const data = await call<{ path: string; text: string }>("read_document", {
    path,
  });
  return new Sheet(data.path, data.text);
}
const key = "doumark.session.v1";
/** Serialize disk writes so a slow earlier write can never replace a newer draft. */
export class Recovery<T> {
  ready = false;
  private timer = 0;
  private tail: Promise<void> = Promise.resolve();
  constructor(private capture: () => T) {}
  async read(): Promise<T | null> {
    const raw = native
      ? await call<string | null>("read_session")
      : localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  }
  schedule() {
    if (!this.ready) return;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(
      () => this.flush().catch((e) => message(`暂存失败：${e}`)),
      350,
    );
  }
  flush() {
    clearTimeout(this.timer);
    if (!this.ready) return Promise.resolve();
    const data = JSON.stringify(this.capture());
    if (!native) {
      localStorage.setItem(key, data);
      return Promise.resolve();
    }
    return (this.tail = this.tail
      .catch(() => {})
      .then(() => call<void>("write_session", { data })));
  }
  async protectClose() {
    if (native) {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const win = getCurrentWindow();
      await win.onCloseRequested(async (e) => {
        e.preventDefault();
        try {
          await this.flush();
          await win.destroy();
        } catch (err) {
          message(`关闭前暂存失败：${err}`);
        }
      });
    } else
      addEventListener("pagehide", () => {
        void this.flush();
      });
  }
}
