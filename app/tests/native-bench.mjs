// Windows release acceptance. Build with an isolated Tauri identifier; never open the user's session.
// node tests/native-bench.mjs (from app/, with Rust and the Windows linker on PATH).
import { chromium, expect } from "@playwright/test";
import { spawn, execFileSync } from "node:child_process";
import { join, resolve, relative, isAbsolute } from "node:path";
import { tmpdir, release, totalmem, cpus } from "node:os";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  existsSync,
  rmSync,
  readFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
if (process.platform !== "win32") throw Error("Requires Windows WebView2");
const dir = mkdtempSync(join(tmpdir(), "doumark-accept-")),
  id = `studio.doumark.bench${Date.now()}`,
  cfg = join(dir, "bench.json");
const data = join(process.env.APPDATA, id),
  local = join(process.env.LOCALAPPDATA, id);
if (existsSync(data) || existsSync(local))
  throw Error("Test profile already exists");
const target = join(
  resolve(process.env.CARGO_TARGET_DIR || "src-tauri/target"),
  "native-acceptance",
);
writeFileSync(cfg, JSON.stringify({ identifier: id }));
execFileSync(
  process.execPath,
  [
    "node_modules/@tauri-apps/cli/tauri.js",
    "build",
    "--no-bundle",
    "--config",
    cfg,
  ],
  { stdio: "inherit", env: { ...process.env, CARGO_TARGET_DIR: target } },
);
const exe = join(target, "release", "doumark.exe");
const reserve = createServer();
await new Promise((r) => reserve.listen(0, "127.0.0.1", r));
const port = reserve.address().port;
await new Promise((r) => reserve.close(r));
let proc, browser;
async function launch() {
  const t = Date.now();
  proc = spawn(exe, [], {
    windowsHide: true,
    env: {
      ...process.env,
      WEBVIEW2_USER_DATA_FOLDER: join(dir, "webview"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1`,
    },
  });
  proc.on("error", console.error);
  for (let i = 0; i < 180; i++) {
    if (proc.exitCode !== null) throw Error("App exited: " + proc.exitCode);
    try {
      const info = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (info.ok) {
        browser = await chromium.connectOverCDP(
          (await info.json()).webSocketDebuggerUrl,
          { timeout: 1500 },
        );
        break;
      }
    } catch {}
    await sleep(100);
  }
  if (!browser?.isConnected())
    throw Error("Test WebView debugger did not connect");
  const context = browser.contexts()[0];
  const p = context.pages()[0] ?? (await context.waitForEvent("page"));
  p.setDefaultTimeout(15000);
  p.on("pageerror", (e) => console.error("WebView:", e.message));
  p.on("console", (m) => {
    if (m.type() === "error") console.error("WebView:", m.text());
  });
  await p.locator(".cm-content").first().waitFor();
  const ready = await p.evaluate(
    () =>
      performance.timeOrigin +
      performance.getEntriesByName("doumark:editable")[0].startTime,
  );
  return { p, context, ms: Math.round(ready - t) };
}
async function memory() {
  await sleep(1100);
  const command = `$all=Get-CimInstance Win32_Process; $ids=@(${proc.pid}); for($i=0;$i -lt $ids.Count;$i++){ $ids+=@($all | Where-Object ParentProcessId -eq $ids[$i] | ForEach-Object ProcessId) }; $p=Get-Process -Id $ids -ea SilentlyContinue; [pscustomobject]@{processes=$p.Count;workingMiB=[math]::Round(($p | Measure-Object WorkingSet64 -Sum).Sum/1MB,1);privateMiB=[math]::Round(($p | Measure-Object PrivateMemorySize64 -Sum).Sum/1MB,1)} | ConvertTo-Json -Compress`;
  return JSON.parse(
    execFileSync("powershell", ["-NoProfile", "-Command", command], {
      encoding: "utf8",
    }),
  );
}
async function close(page) {
  if (proc?.exitCode === null) {
    const closing = proc;
    const exited = new Promise((r) => closing.once("exit", r));
    if (page) await page.getByRole("button", { name: "关闭窗口" }).click();
    else
      execFileSync("powershell", [
        "-NoProfile",
        "-Command",
        `(Get-Process -Id ${proc.pid}).CloseMainWindow()`,
      ]);
    await Promise.race([
      exited,
      sleep(10000).then(() => {
        if (closing.exitCode === null) throw Error("Close timed out");
      }),
    ]);
  }
  await browser?.close();
}
try {
  const { p, context, ms } = await launch();
  const cdp = await context.newCDPSession(p);
  await expect(p.locator(".cm-content")).toBeFocused();
  await cdp.send("Input.imeSetComposition", {
    text: "nihao",
    selectionStart: 5,
    selectionEnd: 5,
  });
  await cdp.send("Input.insertText", { text: "你好，稿纸。" });
  await expect(p.locator(".cm-content")).toHaveText("你好，稿纸。");
  await p.keyboard.press("Alt+f");
  await expect(p.getByRole("menuitem", { name: "新建稿纸" })).toBeFocused();
  await p.keyboard.press("Escape");
  await expect(p.locator(".cm-content")).toBeFocused();
  // Exercise the installed native frame, not just a simulated DOM toolbar.
  const windowState = (name) =>
    p.evaluate(
      (cmd) => window.__TAURI_INTERNALS__.invoke("plugin:window|" + cmd),
      name,
    );
  expect(await windowState("is_decorated")).toBe(false);
  const max = p.getByRole("button", { name: "最大化", exact: true });
  await max.click();
  await expect(
    p.getByRole("button", { name: "还原", exact: true }),
  ).toBeVisible();
  expect(await windowState("is_maximized")).toBe(true);
  // Dispatch the second press of a titlebar double click to the real drag-region handler.
  await p
    .locator(".titlebar-space")
    .dispatchEvent("mousedown", { button: 0, detail: 2 });
  await expect(max).toBeVisible();
  expect(await windowState("is_maximized")).toBe(false);
  const single = await memory();
  await p.getByRole("menuitem", { name: /^视图/ }).click();
  await p.getByRole("menuitem", { name: "在右侧对照当前稿" }).click();
  await expect(p.locator(".paper")).toHaveCount(2);
  const split = await memory();
  await p.getByRole("menuitem", { name: /^视图/ }).click();
  await p.getByRole("menuitem", { name: "插件管理…" }).click();
  await p.locator("#plugin-sample").click();
  await p.getByRole("button", { name: "启用", exact: true }).click();
  await expect(p.locator("#plugin-status")).toContainText("写作计数", {
    timeout: 15000,
  });
  await p.locator("#plugins").getByRole("button", { name: "关闭" }).click();
  const plugin = await memory();
  console.log(
    JSON.stringify({
      system: {
        windows: release(),
        cpu: cpus()[0].model,
        ramGiB: +(totalmem() / 2 ** 30).toFixed(1),
      },
      coldProcessToEditableMs: ms,
      single,
      split,
      splitWithPlugin: plugin,
    }),
  );
  const folder = join(dir, "library");
  mkdirSync(folder);
  for (let i = 0; i < 10000; i++)
    writeFileSync(join(folder, `document-${i}.md`), "");
  const raw =
    "\uFEFF## 稿纸\r\n\r\n- 列表\n  1. 混合\r\n\r\n|甲|乙|\n|---|---|\n|1|2|\r\n{{保留未知语法}}";
  const file = join(folder, "000-source.md");
  writeFileSync(file, raw);
  // Restore a real large root on reload; send a browser input event while the native scan is outstanding.
  await p.exposeFunction("typeDuringScan", () =>
    p.keyboard.insertText("目录扫描时也能写"),
  );
  await p.addInitScript(() => {
    let requested = false;
    document.addEventListener("input", () => {
      if (document.getElementById("tree")?.textContent === "正在读取…")
        window.typedDuringScan = true;
    });
    new MutationObserver(() => {
      if (
        !requested &&
        document.getElementById("tree")?.textContent === "正在读取…"
      ) {
        requested = true;
        window.typeDuringScan();
      }
    }).observe(document, { childList: true, subtree: true });
  });
  await p.evaluate(async (folder) => {
    const ipc = window.__TAURI_INTERNALS__;
    const data = JSON.parse(await ipc.invoke("read_session"));
    data.root = folder;
    data.sidebar = true;
    await ipc.invoke("write_session", { data: JSON.stringify(data) });
  }, folder);
  await p.reload();
  await expect(p.locator("#tree .entry").first()).toBeVisible();
  if (!(await p.evaluate(() => window.typedDuringScan)))
    throw Error("No input observed during folder scan");
  await close(p);
  const restored = await launch();
  await expect(restored.p.locator(".cm-content").first()).toContainText(
    "目录扫描时也能写",
  );
  await expect(restored.p.locator(".paper")).toHaveCount(2);
  const r = restored.p;
  await r
    .locator("#tree")
    .getByRole("button", { name: "000-source.md", exact: true })
    .click();
  await expect(r.locator("#status")).toContainText("000-source.md");
  await r.locator(".paper.active .paper-mode").click();
  await r.keyboard.press("Control+s");
  await expect(r.locator("#status")).toContainText("已保存");
  if (readFileSync(file, "utf8") !== raw)
    throw Error("Roundtrip changed bytes");
  await r.keyboard.press("Control+End");
  await r.keyboard.insertText("本地修改");
  await expect(r.locator("#status")).toContainText("已自动保存");
  if (readFileSync(file, "utf8") !== raw + "本地修改")
    throw Error("Autosave changed untouched bytes");
  // Real WebView file paste, native storage and reading a percent-encoded local URL.
  const gif = "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
  const edit = r.locator(".paper.active .cm-content");
  await edit.evaluate((node, data) => {
    const dt = new DataTransfer();
    dt.items.add(
      new File(
        [Uint8Array.from(atob(data), (c) => c.charCodeAt(0))],
        "图 1.gif",
        { type: "image/gif" },
      ),
    );
    node.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: dt,
      }),
    );
  }, gif);
  await expect(edit).toContainText("000-source_image/");
  expect(readFileSync(join(folder, "000-source_image", "图 1.gif"))).toEqual(
    Buffer.from(gif, "base64"),
  );
  await r.keyboard.press("Enter");
  await r.locator(".paper.active .paper-mode").click();
  await expect(edit.locator(".picture img")).toBeVisible();
  await r.keyboard.press("Control+End");
  for (const ext of ["pdf", "html"]) {
    const format = ext.toUpperCase(),
      dest = join(dir, "稿纸." + ext);
    await r.keyboard.press("Alt+f");
    await r.getByRole("menuitem", { name: `导出为 ${format}…` }).click();
    execFileSync(
      "powershell",
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        resolve("tests/native-export-dialog.ps1"),
        String(proc.pid),
        `导出为 ${format}`,
        dest,
      ],
      { timeout: 20000 },
    );
    await expect.poll(() => existsSync(dest), { timeout: 15000 }).toBe(true);
    const content = readFileSync(dest);
    if (ext === "pdf") expect(content.subarray(0, 5).toString()).toBe("%PDF-");
    else {
      expect(content.toString("utf8")).toContain("<h2>稿纸</h2>");
      expect(content.toString("utf8")).toContain(
        "data:image/gif;base64," + gif,
      );
    }
    await expect(r.locator("#print-export")).toHaveCount(0);
  }
  writeFileSync(file, "外部修改");
  await r.keyboard.insertText("继续写作");
  await expect(r.getByRole("alert")).toContainText("未覆盖");
  if (readFileSync(file, "utf8") !== "外部修改")
    throw Error("External edit lost");
  console.log(
    "10,000-file scan, native close/reopen, byte preservation and save conflict passed",
  );
  await close();
} finally {
  if (proc?.exitCode === null) proc.kill();
  await browser?.close().catch(() => {});
  for (const [owned, base] of [
    [dir, tmpdir()],
    [data, process.env.APPDATA],
    [local, process.env.LOCALAPPDATA],
  ]) {
    const child = relative(resolve(base), resolve(owned));
    if (
      !child ||
      child.startsWith("..") ||
      isAbsolute(child) ||
      !/^(doumark-accept-[a-zA-Z0-9]+|studio\.doumark\.bench\d+)$/.test(child)
    )
      throw Error("Unexpected cleanup path");
    if (existsSync(owned))
      try {
        rmSync(owned, {
          recursive: true,
          force: true,
          maxRetries: 5,
          retryDelay: 200,
        });
      } catch {
        console.warn("Temporary test data retained:", owned);
      }
  }
}
