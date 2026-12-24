import { test, expect } from "@playwright/test";
test("declarative themes persist and invalid values cannot change the UI", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("menuitem", { name: /^主题/ }).click();
  await page.getByRole("menuitemradio", { name: "夜间稿纸" }).click();
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
  await page.getByRole("menuitem", { name: /^主题/ }).click();
  await expect(
    page.getByRole("menuitemradio", { name: "夜间稿纸" }),
  ).toBeChecked();
  const choosing = page.waitForEvent("filechooser");
  await page.getByRole("menuitem", { name: "导入主题 JSON…" }).click();
  await (
    await choosing
  ).setFiles({
    name: "theme.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ paper: "#fedabc", gap: 24 })),
  });
  await expect(page.locator("body")).toHaveCSS("color", "rgb(51, 58, 53)");
  const bg = () =>
    page.evaluate(() =>
      document.documentElement.style.getPropertyValue("--paper"),
    );
  expect(await bg()).toBe("#fedabc");
  await page.locator("#theme-file").setInputFiles({
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"paper":"url(invalid)"}'),
  });
  await expect(page.getByRole("alert")).toContainText("无效颜色");
  expect(await bg()).toBe("#fedabc");
});
