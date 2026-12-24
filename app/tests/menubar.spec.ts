import { test, expect } from "@playwright/test";

test("all seven menus fit the minimum window and can be used without a mouse", async ({
  page,
}) => {
  await page.setViewportSize({ width: 480, height: 340 });
  await page.goto("/");
  const bar = page.getByRole("menubar"),
    editor = page.getByRole("textbox", { name: "稿纸正文" });
  await expect(editor).toBeFocused();
  // Include the native caption buttons when checking the 480px minimum width.
  await page.evaluate(() => {
    document.documentElement.classList.add("desktop-frame");
    document.querySelector<HTMLElement>("#window-controls")!.hidden = false;
  });
  const title = page.getByRole("banner");
  await expect(title.getByRole("menubar")).toBeVisible();
  await expect(title).not.toContainText("DouMark");
  await expect(title).toHaveCSS("height", "32px");
  expect(await title.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(
    true,
  );
  expect(
    await page.locator(".titlebar-space").evaluate((e) => e.clientWidth),
  ).toBeGreaterThanOrEqual(20);
  await expect(bar.getByRole("menuitem")).toHaveText([
    "文件",
    "编辑",
    "段落",
    "格式",
    "视图",
    "主题",
    "帮助",
  ]);
  expect(await bar.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  await page.keyboard.press("Alt+f");
  await expect(page.getByRole("menuitem", { name: "新建稿纸" })).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  const popup = page.getByRole("menu", { name: /^帮助/ });
  await expect(popup).toBeVisible();
  expect(
    await popup.evaluate((e) => e.getBoundingClientRect().right),
  ).toBeLessThanOrEqual(480);
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("dialog", { name: "快捷键与菜单" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(editor).toBeFocused();
  await page.keyboard.press("Alt+o");
  await expect(page.getByRole("menuitem", { name: "加粗" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(editor).toBeFocused();
  await bar.getByRole("menuitem", { name: /^文件/ }).click();
  await bar.getByRole("menuitem", { name: /^主题/ }).hover();
  await expect(
    page.getByRole("menuitemradio", { name: "暖白稿纸" }),
  ).toBeChecked();
  await bar.getByRole("menuitem", { name: /^段落/ }).click();
  await expect(page.getByRole("menuitem", { name: "一级标题" })).toBeVisible();
  await editor.click({ position: { x: 6, y: 8 } });
  await expect(page.getByRole("menu")).toHaveCount(0);
});

test("menu formatting and paragraph edits use the active split and its undo history", async ({
  page,
}) => {
  await page.goto("/");
  const paper = page.getByRole("textbox", { name: "稿纸正文" });
  await expect(paper).toBeFocused();
  await page.keyboard.insertText("保留左稿");
  await page.keyboard.press("Alt+v");
  await page.getByRole("menuitem", { name: "在右侧对照当前稿" }).click();
  await page.keyboard.press("Alt+f");
  await page.keyboard.press("Enter");
  await page.locator(".paper.active .paper-mode").click();
  await page.keyboard.insertText("第一行\n第二行\n保留末行");
  await page.keyboard.press("Control+Home");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Alt+p");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  const lines = paper.last().locator(".cm-line");
  await expect(lines).toHaveText(["## 第一行", "## 第二行", "保留末行"]);
  await page.keyboard.press("Alt+e");
  await page.keyboard.press("Enter");
  await expect(lines).toHaveText(["第一行", "第二行", "保留末行"]);
  await page.keyboard.press("Control+Home");
  await page.keyboard.press("Shift+End");
  await page.getByRole("menuitem", { name: /^格式/ }).click();
  await page.getByRole("menuitem", { name: "加粗" }).click();
  await expect(lines.first()).toHaveText("**第一行**");
  await page.keyboard.press("Control+z");
  await expect(lines.first()).toHaveText("第一行");
  await expect(paper.first()).toHaveText("保留左稿");
  await expect(paper.last()).toBeFocused();
});
