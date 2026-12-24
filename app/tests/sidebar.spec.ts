import { test, expect } from "@playwright/test";
import { mockFolder } from "./folder-fixture";

test("sidebar reverses in flight, keeps a fixed tree width and restores the final state", async ({
  page,
}) => {
  await page.goto("/");
  const sidebar = page.locator("#sidebar"),
    toggle = page.getByRole("button", { name: "文档栏", exact: true });
  const widths = await sidebar.evaluate((el) => {
    const button = document.querySelector<HTMLButtonElement>("#toggle")!;
    const width = () => el.getBoundingClientRect().width;
    const initial = width();
    button.click();
    width();
    // Sample the transition midpoint without depending on CI frame rate.
    const sliding = el
      .getAnimations()
      .find((a) => (a as CSSTransition).transitionProperty === "width")!;
    sliding.pause();
    sliding.currentTime = 80;
    const middle = width(),
      tree = el.firstElementChild!.getBoundingClientRect().width;
    button.click();
    const reversing = width();
    return { initial, middle, tree, reversing };
  });
  expect(widths.initial).toBe(0);
  expect(widths.middle).toBeGreaterThan(0);
  expect(widths.middle).toBeLessThan(widths.tree);
  expect(Math.abs(widths.reversing - widths.middle)).toBeLessThan(2);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(sidebar).toBeHidden();
  await toggle.click();
  await expect
    .poll(() => sidebar.evaluate((e) => e.clientWidth))
    .toBe(widths.tree);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("doumark.session.v1") || "{}")
            .sidebar,
      ),
    )
    .toBe(true);
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Alt+v");
  const item = page.getByRole("menuitemcheckbox", { name: "文档栏" });
  await expect(item).toBeChecked();
  await item.click();
  await expect(sidebar).toHaveAttribute("inert", "");
  await expect(sidebar).toBeHidden();
});

test("reduced motion toggles immediately and collapsed controls are inert", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const sizes = await page.locator("#sidebar").evaluate((el) => {
    const toggle = document.getElementById("toggle")!;
    toggle.click();
    const open = el.getBoundingClientRect().width;
    toggle.click();
    return {
      open,
      closed: el.getBoundingClientRect().width,
      inert: (el as HTMLElement).inert,
      moving: el.getAnimations().length,
    };
  });
  expect(sizes.open).toBeGreaterThan(0);
  expect(sizes).toMatchObject({ closed: 0, inert: true, moving: 0 });
});

test("sidebar starts at the root without duplicating open documents", async ({
  page,
}) => {
  await mockFolder(page, { "甲.md": "甲", "乙.txt": "乙" });
  await page.goto("/");
  await page.locator("#toggle").click();
  const sidebar = page.locator("#sidebar");
  await expect(sidebar).not.toContainText(/资源管理器|已打开的文档/);
  await expect(
    sidebar.getByRole("button", { name: "甲.md", exact: true }),
  ).toHaveCount(0);
  await expect(sidebar.locator("#root-toggle")).toBeHidden();
  await sidebar.getByRole("button", { name: "打开文件夹…" }).click();
  const root = sidebar.getByRole("button", { name: "笔记", exact: true });
  await expect(sidebar.getByRole("button").first()).toHaveAccessibleName(
    "笔记",
  );
  await expect(
    sidebar.getByRole("button", { name: "甲.md", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  const other = sidebar.getByRole("button", { name: "乙.txt", exact: true });
  await other.click();
  await expect(other).toHaveAttribute("aria-current", "page");
  await root.click();
  await expect(other).toBeHidden();
  await root.click();
  await expect(other).toBeVisible();
});
