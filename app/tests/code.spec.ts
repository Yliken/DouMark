import { expect, test } from "@playwright/test";
test("language annotations select a grammar without interpreting literal code as Markdown", async ({
  page,
}) => {
  await page.goto("/");
  const body = page.locator(".cm-content");
  await expect(body).toBeFocused();
  const raw = [
    "```python",
    'def run(): return "**value**"',
    "```",
    "```text",
    'def run(): return "**value**"',
    "```",
    "~~~unknown",
    "return 3",
    "~~~",
    "正文",
  ];
  await page.keyboard.insertText(raw.join("\n"));
  await expect(body.locator(".code-info")).toHaveText([
    "python",
    "text",
    "unknown",
  ]);
  await expect(body.locator(".code-keyword")).toHaveText(["def", "return"]);
  await expect(body.locator(".strong")).toHaveCount(0);
  await page.locator(".paper-mode").click();
  await expect(body.locator(".cm-line")).toHaveText(raw);
});
test("mouse below the last fence and Ctrl+Enter leave code; ordinary Enter still edits it", async ({
  page,
}) => {
  await page.goto("/");
  const body = page.locator(".cm-content");
  await expect(body).toBeFocused();
  await page.keyboard.insertText("```text\nhello\n```");
  await body.getByText("hello", { exact: true }).click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("more");
  await expect(
    body.locator(".code-line").filter({ hasText: "more" }),
  ).toHaveCount(1);
  const box = await body.locator(".cm-line").last().boundingBox();
  await page.mouse.click(box!.x + 20, box!.y + box!.height + 25);
  await page.keyboard.insertText("outside");
  await expect(body.locator(".cm-line:not(.code-line)")).toHaveText("outside");
  await body.getByText("hello", { exact: true }).click();
  await page.keyboard.press("Control+Enter");
  await page.keyboard.insertText("back ");
  await expect(body.locator(".cm-line:not(.code-line)")).toHaveText(
    "back outside",
  );
});
test("exit an unfinished tilde fence and leave a completed fence with ArrowDown", async ({
  page,
}) => {
  await page.goto("/");
  const body = page.locator(".cm-content");
  await expect(body).toBeFocused();
  await page.keyboard.insertText("~~~~python\nx = 1");
  await page.keyboard.press("Control+Enter");
  await page.keyboard.insertText("正文");
  await page.locator(".paper-mode").click();
  await expect(body.locator(".cm-line")).toHaveText([
    "~~~~python",
    "x = 1",
    "~~~~",
    "正文",
  ]);
  await page.keyboard.press("Control+a");
  await page.keyboard.insertText("```\nx\n```");
  await page.locator(".paper-mode").click();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.insertText("after");
  await expect(body.locator(".cm-line:not(.code-line)")).toHaveText("after");
});
