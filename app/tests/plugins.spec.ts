import { test, expect, type Page } from "@playwright/test";
const manager = async (p: Page) => {
  await p.getByRole("menuitem", { name: /^视图/ }).click();
  await p.getByRole("menuitem", { name: "插件管理…" }).click();
};
test("isolated plugin views inherit the theme and failing commands cannot interrupt editing", async ({
  page,
}) => {
  await page.goto("/");
  await manager(page);
  await page.locator("#plugin-sample").click();
  await page.getByRole("button", { name: "启用", exact: true }).click();
  await expect(page.locator("#plugin-status")).toHaveText("写作计数 · 0");
  await page.locator("#plugins").getByRole("button", { name: "关闭" }).click();
  await page
    .locator("#plugin-bottom")
    .getByRole("button", { name: "记一次" })
    .click();
  await expect(page.locator("#plugin-status")).toHaveText("写作计数 · 1");
  await manager(page);
  await page
    .locator("#plugin-file")
    .setInputFiles({
      name: "fault.js",
      mimeType: "text/javascript",
      buffer: Buffer.from(
        `doumark.command('fault','故障测试','none',()=>{throw Error('failure')})`,
      ),
    });
  await page.getByRole("button", { name: "启用", exact: true }).click();
  await page.getByRole("button", { name: "故障测试" }).click();
  await expect(page.getByRole("alert")).toContainText("fault.js 已停用");
  await page.locator(".cm-content").click();
  await page.keyboard.insertText("仍可写作");
  await expect(page.locator(".cm-content")).toHaveText("仍可写作");
});
test("plugin document access requires a grant per sheet; edits share undo", async ({
  page,
}) => {
  await page.goto("/");
  await manager(page);
  await page
    .locator("#plugin-file")
    .setInputFiles({
      name: "note.js",
      mimeType: "text/javascript",
      buffer: Buffer.from(
        `doumark.edit('append','追加书签',ctx=>({from:ctx.document.to,to:ctx.document.to,insert:'书签'}));doumark.status(typeof window+' / '+typeof fetch)`,
      ),
    });
  await page.getByRole("button", { name: "启用", exact: true }).click();
  await expect(page.locator("#plugin-status")).toHaveText(
    "undefined / undefined",
  );
  await page.getByRole("button", { name: "追加书签" }).click();
  await expect(page.getByRole("alert")).toContainText("授权");
  await manager(page);
  await page.getByLabel("note.js 的文档权限").selectOption("edit");
  await page.getByRole("button", { name: "追加书签" }).click();
  await expect(page.locator(".cm-content")).toHaveText("书签");
  await page.locator(".cm-content").click();
  await page.keyboard.press("Control+z");
  await expect(page.locator(".cm-content")).toHaveText("");
  await page.getByRole("menuitem", { name: /^文件/ }).click();
  await page.getByRole("menuitem", { name: "新建稿纸" }).click();
  await manager(page);
  await expect(page.getByLabel("note.js 的文档权限")).toHaveValue("none");
});
