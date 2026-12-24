import { expect, test, type Page } from "@playwright/test";

async function openSaved(page: Page, text: string) {
  await page.addInitScript((text) => {
    localStorage.setItem(
      "doumark.session.v1",
      JSON.stringify([{ path: "C:/标记.md", text, expected: text }]),
    );
  }, text);
  await page.goto("/");
  await expect(page.locator("#status")).toContainText("标记.md · 已保存");
  await expect(page.locator(".cm-content")).toBeFocused();
}

test("inline delimiters at either edge are editable without revealing other spans", async ({
  page,
}) => {
  await openSaved(page, "_斜_ **d**!");
  const body = page.locator(".cm-content");
  await page.keyboard.press("End");
  await expect(body).toHaveText("斜 d!");
  await page.keyboard.press("ArrowLeft"); // Immediately after **d**.
  await expect(body).toHaveText("斜 **d**!");
  await expect(body.locator(".strong")).toHaveText("d");
  await page.keyboard.press("ArrowLeft"); // Inside the closing pair, not over it.
  await page.keyboard.insertText("x");
  await page.locator(".paper-mode").click();
  await expect(body).toHaveText("_斜_ **d*x*!");
  await page.keyboard.press("Control+z");
  await expect(body).toHaveText("_斜_ **d**!");
  await page.locator(".paper-mode").click();
  await page.keyboard.press("End");
  await body.locator(".strong").click({ position: { x: 1, y: 5 } });
  await expect(body).toHaveText("斜 **d**!");
  await expect(page.locator("#status")).toContainText("已保存");
});

test("a hidden heading prefix can be reached and edited in place", async ({
  page,
}) => {
  await openSaved(page, "# 标题");
  const body = page.locator(".cm-content");
  await page.keyboard.press("End");
  await expect(body.locator(".h1")).toHaveText("标题");
  await body.locator(".h1").click({ position: { x: 1, y: 8 } });
  await expect(body.locator(".h1")).toHaveText("# 标题");
  await page.keyboard.press("Control+Home");
  await page.keyboard.insertText("#");
  await expect(body.locator(".h2")).toHaveText("## 标题");
  await page.keyboard.press("End");
  await expect(body.locator(".h2")).toHaveText("标题");
  await page.keyboard.press("Control+z");
  await expect(body.locator(".h1")).toBeVisible();
  await expect(page.locator("#status")).toContainText("已保存");
});

test("only the focused split reveals markers, without dirtying the manuscript", async ({
  page,
}) => {
  await openSaved(page, "**d**");
  const bodies = page.locator(".cm-content");
  await page.keyboard.press("End");
  await page.keyboard.press("Alt+v");
  await page.getByRole("menuitem", { name: "在右侧对照当前稿" }).click();
  await expect(bodies.first()).toHaveText("d");
  await expect(bodies.last()).toHaveText("**d**");
  await bodies.first().locator(".strong").click();
  await expect(bodies.first()).toHaveText("**d**");
  await expect(bodies.last()).toHaveText("d");
  await expect(page.locator("#status")).toContainText("已保存");
});
