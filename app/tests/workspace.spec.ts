import { test, expect } from "@playwright/test";
const long = Array.from({ length: 200 }, (_, i) => `第 ${i} 段文字`).join("\n");
test("reference paper keeps left selection and scroll and scopes status to active document", async ({
  page,
}) => {
  await page.addInitScript(
    ({ long }) => {
      const docs = [
        { path: "C:/指南.md", text: long, expected: long },
        { path: "C:/参考.md", text: "## 参考", expected: "## 参考" },
      ];
      localStorage.setItem("doumark.session.v1", JSON.stringify(docs));
    },
    { long },
  );
  await page.goto("/");
  const paper = page.locator(".paper");
  await expect(paper.locator("h2")).toContainText("指南.md");
  await page.keyboard.press("Control+Home");
  await page.keyboard.press("Shift+End");
  await paper.locator(".cm-scroller").evaluate((e) => {
    e.scrollTop = 750;
  });
  await page.waitForFunction(
    () => document.querySelector(".cm-scroller")!.scrollTop > 700,
  );
  const before = await paper
    .locator(".cm-scroller")
    .evaluate((e) => e.scrollTop);
  await page.getByRole("button", { name: "文档栏", exact: true }).click();
  await page.getByRole("button", { name: "参考.md 的菜单" }).click();
  await page.getByRole("button", { name: "在右侧打开", exact: true }).click();
  await expect(paper).toHaveCount(2);
  await expect(page.locator("#status")).toContainText("参考.md");
  await page.locator(".paper.active .paper-mode").click();
  await expect(paper.last().locator(".cm-content")).toHaveText("## 参考");
  await page.keyboard.press("End");
  await page.keyboard.insertText("改");
  await expect(page.locator("#status")).toContainText("已修改");
  await paper.last().getByRole("button", { name: "关闭此稿纸" }).click();
  await expect(paper).toHaveCount(1);
  await expect(page.locator("#status")).toContainText("指南.md");
  expect(
    await paper.locator(".cm-scroller").evaluate((e) => e.scrollTop),
  ).toBeCloseTo(before, 0);
  expect(await page.evaluate(() => getSelection()?.toString())).toBe(
    "第 0 段文字",
  );
});
test("two views of one document synchronize changes and share undo", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".cm-content")).toBeFocused();
  await page.keyboard.insertText("## 左稿");
  await page.getByRole("menuitem", { name: /^视图/ }).click();
  await page.getByRole("menuitem", { name: "在下方对照当前稿" }).click();
  await page.locator(".paper.active .paper-mode").click();
  const docs = page.locator(".cm-content");
  await expect(docs.nth(1)).toHaveText("## 左稿");
  await page.keyboard.press("End");
  await page.keyboard.insertText("同步");
  await expect(docs.first()).toHaveText("左稿同步");
  await docs.first().click();
  await page.keyboard.press("Control+z");
  await expect(docs.nth(1)).toHaveText("## 左稿");
});
