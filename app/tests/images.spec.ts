import { test, expect } from "@playwright/test";
test("image settings preview each location, reject traversal and persist only on save", async ({
  page,
}) => {
  await page.goto("/");
  const open = async () => {
    await page.keyboard.press("Alt+f");
    await page.getByRole("menuitem", { name: "设置…" }).click();
  };
  await open();
  const select = page.getByLabel("保存位置"),
    preview = page.locator("#image-preview");
  await expect(preview).toHaveText("./未命名_image/图片.png");
  await select.selectOption("shared");
  await expect(preview).toHaveText("./images/图片.png");
  await select.selectOption("beside");
  await expect(preview).toHaveText("./图片.png");
  await select.selectOption("custom");
  const path = page.getByLabel("相对目录");
  await path.fill("../outside");
  await page.getByRole("button", { name: "保存设置" }).click();
  await expect(path).toBeFocused();
  await path.fill("资料/插图");
  await page.getByRole("button", { name: "保存设置" }).click();
  await page.reload();
  await open();
  await expect(preview).toHaveText("./资料/插图/图片.png");
  await select.selectOption("shared");
  await page.getByRole("button", { name: "取消", exact: true }).click();
  await open();
  await expect(select).toHaveValue("custom");
});

test("an image at the caret is visible immediately with no trailing character", async ({
  page,
}) => {
  await page.goto("/");
  const body = page.locator(".cm-content");
  await expect(body).toBeFocused();
  const src =
    "![示例](data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==)";
  await page.keyboard.insertText(src);
  await expect(body.locator(".picture img")).toBeVisible();
  await page.locator(".paper-mode").click();
  await expect(body).toHaveText(src);
});
