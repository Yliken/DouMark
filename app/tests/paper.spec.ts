import { test, expect } from "@playwright/test";
test("first paper accepts IME input without replacing its composition range", async ({
  page,
  context,
}) => {
  await page.goto("/");
  const body = page.getByRole("textbox", { name: "稿纸正文" });
  await expect(body).toBeFocused();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Input.imeSetComposition", {
    text: "## ni",
    selectionStart: 5,
    selectionEnd: 5,
  });
  await expect(body).toContainText("## ni");
  await expect(body.locator(".heading")).toHaveCount(0);
  await cdp.send("Input.insertText", { text: "## 你好" });
  await expect(body.locator(".h2")).toHaveText("你好");
  await body.click();
  await expect(body).not.toContainText("##");
  await page.locator(".paper.active .paper-mode").click();
  await expect(body).toContainText("## 你好");
  await page.keyboard.press("Control+z");
  await expect(body).not.toContainText("你好");
});
test("mixed endings, BOM and unknown syntax survive local edits", async ({
  page,
}) => {
  await page.goto("/");
  const results = await page.evaluate(async () => {
    const { Manuscript } = await import("/src/document.ts"),
      { Paper } = await import("/src/editor.ts");
    const raw =
      "\uFEFF## 甲\r\n- 混合\n  1. 列表\r未知 {{保留}}\r\n| A | B |\n|---|---|\n| 1 | 2 |\r\n";
    const d = new Manuscript(raw),
      p = new Paper(d, document.createElement("section"));
    for (let i = 0; i < 6; i++) p.setSource(!p.source);
    const initial = d.serialize();
    p.view.dispatch({
      changes: { from: 3, to: 13, insert: "改\n段" },
      userEvent: "input",
    });
    const edited = d.serialize();
    d.travel(p.view);
    const undone = d.serialize();
    d.travel(p.view, true);
    const redone = d.serialize();
    p.destroy();
    return { raw, initial, edited, undone, redone };
  });
  expect(results.initial).toBe(results.raw);
  expect(results.undone).toBe(results.raw);
  expect(results.redone).toBe(results.edited);
  expect(results.edited).toContain("{{保留}}\r\n| A | B |");
});
test("list continuation and undo use the same text in both modes", async ({
  page,
}) => {
  await page.goto("/");
  const body = page.locator(".cm-content");
  await expect(body).toBeFocused();
  await page.keyboard.insertText("- 一");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("二");
  await expect(body.locator(".bullet")).toHaveCount(2);
  await page.locator(".paper.active .paper-mode").click();
  await expect(body).toContainText("- 二");
  await page.keyboard.press("Control+z");
  await expect(body).not.toContainText("二");
});
