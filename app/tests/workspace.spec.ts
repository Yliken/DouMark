import { test, expect } from "@playwright/test";
import { mockFolder } from "./folder-fixture";
const long = Array.from({ length: 200 }, (_, i) => `第 ${i} 段文字`).join("\n");
test("reference paper keeps left selection and scroll and scopes status to active document", async ({
  page,
}) => {
  await mockFolder(page, { "指南.md": long, "参考.md": "## 参考" });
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
  await page.getByRole("button", { name: "打开文件夹…", exact: true }).click();
  await page.getByRole("button", { name: "参考.md", exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "在右侧打开", exact: true }).click();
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

test("editor context commands use the clicked paper and keep its selected text", async ({page}) => {
  await mockFolder(page, {"甲.md":"一二三四", "乙.md":"乙正文"});
  await page.goto("/"); await page.locator("#toggle").click();
  await page.getByRole("button",{name:"打开文件夹…"}).click();
  await page.getByRole("button",{name:"乙.md"}).click({button:"right"});
  await page.getByRole("menuitem",{name:"在右侧打开"}).click();
  const left = page.locator(".cm-content").first();
  await left.press("Control+Home"); await left.press("Shift+End");
  await left.locator(".cm-line").first().click({button:"right",position:{x:12,y:10}});
  await page.getByRole("menuitem",{name:"加粗"}).click();
  await expect(left).toContainText("**一二三四**");
  await left.press("Shift+F10"); await page.keyboard.press("Escape");
  await expect(left).toBeFocused();
  await expect(page.locator(".cm-content").last()).toHaveText("乙正文");
});
