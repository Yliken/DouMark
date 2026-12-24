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
    const button = document.querySelector<HTMLButtonElement>("#mode")!;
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
    document.querySelector<HTMLButtonElement>("#mode")!.click();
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
