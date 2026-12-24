import { test, expect } from "@playwright/test";
test("unnamed draft recovers after closing and reopening", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expect(page.locator(".cm-content")).toBeFocused();
  await page.keyboard.insertText("未保存的草稿");
  await expect(page.locator("#status")).toContainText("已修改");
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("doumark.session.v1")))
    .toContain("未保存的草稿");
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto("http://127.0.0.1:1420");
  await expect(reopened.locator(".cm-content")).toHaveText("未保存的草稿");
});
test("saving snapshots only marks the submitted version as saved", async ({
  page,
}) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const { mockIPC, clearMocks } =
      await import("/node_modules/@tauri-apps/api/mocks.js");
    Object.assign(window, { isTauri: true });
    let finish: (p: string) => void = () => {},
      sent = "";
    mockIPC((cmd, args) => {
      if (cmd === "save_document") {
        sent = args.text;
        return new Promise((r) => {
          finish = r;
        });
      }
    });
    const { Sheet } = await import("/src/files.ts?test-native");
    const s = new Sheet(null, "开始");
    const pending = s.save();
    s.doc.edit({ changes: { from: 2, insert: "继续" } });
    finish("C:/note.md");
    await pending;
    clearMocks();
    return {
      sent,
      text: s.doc.serialize(),
      dirty: s.dirty,
      expected: s.expected,
    };
  });
  expect(result).toEqual({
    sent: "开始",
    text: "开始继续",
    dirty: true,
    expected: "开始",
  });
});
test("autosave coalesces edits per file, preserves drafts and pauses after a conflict", async ({
  page,
}) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const { mockIPC, clearMocks } =
      await import("/node_modules/@tauri-apps/api/mocks.js");
    Object.assign(window, { isTauri: true });
    const { Sheet } = await import("/src/files.ts?autosave");
    const named = new Sheet("C:/稿.md", "原文"),
      draft = new Sheet();
    const writes: [string, string][] = [];
    let finish!: () => void;
    mockIPC((cmd, args) => {
      if (cmd !== "save_document") throw Error(cmd);
      writes.push([args.text, args.expected]);
      if (!args.path) throw Error("unexpected file picker");
      if (writes.length === 1)
        return new Promise((r) => (finish = () => r(args.path)));
      throw Error("磁盘文件已更改");
    });
    for (const sheet of [named, draft]) {
      sheet.doc.onChange = () => sheet.scheduleAutoSave();
      sheet.doc.edit({ changes: { from: 0, insert: "甲" } });
      sheet.doc.edit({ changes: { from: 0, insert: "乙" } });
    }
    await new Promise((r) => setTimeout(r, 1000));
    named.doc.edit({ changes: { from: 0, insert: "丙" } });
    finish();
    await named.flushAutoSave();
    await named.flushAutoSave();
    await draft.flushAutoSave();
    clearMocks();
    return { writes, paused: named.autoSavePaused, dirty: named.dirty };
  });
  expect(result).toEqual({
    writes: [
      ["乙甲原文", "原文"],
      ["丙乙甲原文", "乙甲原文"],
    ],
    paused: true,
    dirty: true,
  });
});
