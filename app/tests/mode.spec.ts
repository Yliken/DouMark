import { expect, test } from "@playwright/test";

test("mode changes animate only the current editor and keep its selection and undo", async ({
  page,
}) => {
  await page.goto("/");
  const content = page.getByRole("textbox", { name: "稿纸正文" });
  await expect(content).toBeFocused();
  await page.keyboard.insertText("开篇");
  await page.keyboard.press("Alt+v");
  await page.getByRole("menuitem", { name: "在右侧对照当前稿" }).click();
  await page.keyboard.press("Control+a");
  const result = await page.locator(".paper.active").evaluate((pane) => {
    const editor = pane.querySelector<HTMLElement>(".cm-editor")!;
    const button = document.querySelector<HTMLButtonElement>(
      ".paper.active .paper-mode",
    )!;
    // Drive three switches in one frame to catch queued effects and stale state.
    button.click();
    button.click();
    button.click();
    return {
      same: editor === pane.querySelector(".cm-editor"),
      source: editor.classList.contains("source"),
      activeEffects: editor.getAnimations().length,
      otherEffects: document
        .querySelector(".paper:not(.active) .cm-editor")!
        .getAnimations().length,
      selected: window.getSelection()?.toString(),
    };
  });
  expect(result).toEqual({
    same: true,
    source: true,
    activeEffects: 1,
    otherEffects: 0,
    selected: "开篇",
  });
  await page.keyboard.insertText("新章");
  await page.keyboard.press("Control+z");
  await expect(content.last()).toHaveText("开篇");
  await expect(content.last()).toBeFocused();
});

test("reduced motion switches immediately, and restoring a view never plays its transition", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const n = await page.evaluate(() => {
    document
      .querySelector<HTMLButtonElement>(".paper.active .paper-mode")!
      .click();
    return document.querySelector(".cm-editor.source")!.getAnimations().length;
  });
  expect(n).toBe(0);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("doumark.session.v1") || "{}")
            .panes?.[0].source,
      ),
    )
    .toBe(true);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  await expect(page.locator(".cm-editor.source")).toBeVisible();
  expect(
    await page.locator(".cm-editor").evaluate((e) => e.getAnimations().length),
  ).toBe(0);
});

test("compact paper controls give the footer space back and expose active document details on demand", async ({
  page,
}) => {
  await page.setViewportSize({ width: 480, height: 340 });
  await page.goto("/");
  const paper = page.locator(".paper"),
    editor = page.getByRole("textbox", { name: "稿纸正文" });
  await expect(editor).toBeFocused();
  await page.keyboard.insertText("晚风");
  await expect(page.locator("footer")).toHaveCount(0);
  expect(
    await editor.evaluate(
      (e) => e.closest(".cm-scroller")!.getBoundingClientRect().bottom,
    ),
  ).toBe(340);
  await page.keyboard.press("Alt+v");
  await page.getByRole("menuitem", { name: "在右侧对照当前稿" }).click();
  const leftMode = paper
    .first()
    .getByRole("button", { name: "Markdown 原文", exact: true });
  await leftMode.click();
  await expect(leftMode).toHaveAttribute("aria-pressed", "true");
  await expect(
    paper.last().getByRole("button", { name: "Markdown 原文", exact: true }),
  ).toHaveAttribute("aria-pressed", "false");
  const count = page.getByRole("button", { name: "文档信息，2 字" });
  await expect(count).toHaveCount(1);
  await count.click();
  const details = page.getByRole("region", { name: "文档信息" });
  await expect(details).toBeVisible();
  await expect(details).toContainText("草稿自动暂存 · 2 字");
  const bounds = await details.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(480);
  await page.keyboard.press("Escape");
  await expect(details).toBeHidden();
});
