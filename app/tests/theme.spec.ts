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

test("four extra palettes style the workspace and remember the exact choice", async ({
  page,
}) => {
  await page.goto("/");
  const palette = () =>
    page.evaluate(() =>
      document.documentElement.style.getPropertyValue("--paper"),
    );
  const colors = new Set<string>();
  for (const [name, scheme] of [
    ["杏笺", "light"],
    ["海盐", "light"],
    ["深海", "dark"],
    ["暮紫", "dark"],
  ]) {
    await page.getByRole("menuitem", { name: "主题", exact: true }).click();
    await page.getByRole("menuitemradio", { name }).click();
    await expect(page.locator("html")).toHaveCSS("color-scheme", scheme);
    colors.add(await palette());
  }
  expect(colors.size).toBe(4);
  const before = await palette();
  await page.reload();
  await page.getByRole("menuitem", { name: "主题", exact: true }).click();
  await expect(page.getByRole("menuitemradio", { name: "暮紫" })).toBeChecked();
  expect(await palette()).toBe(before);
});
