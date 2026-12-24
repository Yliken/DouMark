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

test("tree icons distinguish document types and follow folder disclosure without changing control names", async ({
  page,
}) => {
  await mockFolder(page, {
    "笔记.MARKDOWN": "笔记",
    "章节/说明.TXT": "说明",
    "章节/附录.mdown": "附录",
  });
  await page.goto("/");
  await page.locator("#toggle").click();
  await page.getByRole("button", { name: "打开文件夹…" }).click();
  const tree = page.locator("#tree"),
    folder = tree.locator("summary").filter({ hasText: "章节" }),
    root = page.locator("#root-toggle");
  await expect(
    tree
      .getByRole("button", { name: "笔记.MARKDOWN", exact: true })
      .locator(".tree-markdown"),
  ).toBeVisible();
  await expect(folder.locator("svg")).toHaveCount(0);
  await expect(root.locator("svg")).toHaveCount(0);
  await folder.click();
  const text = tree.getByRole("button", { name: "说明.TXT", exact: true });
  await expect(text.locator(".tree-text")).toBeVisible();
  await expect(
    tree
      .getByRole("button", { name: "附录.mdown", exact: true })
      .locator(".tree-markdown"),
  ).toBeVisible();
  await text.click();
  await expect(text).toHaveAttribute("aria-current", "page");
  await root.click();
  await root.click();
  await expect(text).toBeVisible();
  await expect(page.locator(".tree-icon:not([aria-hidden=true])")).toHaveCount(
    0,
  );
});

test("create inside a collapsed folder, correct a duplicate inline and cancel a draft", async ({
  page,
}) => {
  await mockFolder(page, { "首页.md": "首页", "章节/旧稿.md": "内容" });
  await page.goto("/");
  await page.locator("#toggle").click();
  await page.getByRole("button", { name: "打开文件夹…" }).click();
  const group = page
    .locator("details")
    .filter({ has: page.locator('summary[title$="/章节"]') });
  await group.locator("summary").click({ button: "right" });
  await page.getByRole("menuitem", { name: "新建文档" }).click();
  const input = group.getByRole("textbox", { name: "新文档名称" });
  await input.fill("旧稿");
  await input.press("Enter");
  await expect(group.getByRole("alert")).toContainText("已存在");
  await input.fill("第二篇");
  await input.press("Enter");
  await expect(
    group.getByRole("button", { name: "第二篇.md" }),
  ).toHaveAttribute("aria-current", "page");
  await page.getByRole("button", { name: "新建文件夹" }).click();
  await group.getByRole("textbox").fill("草稿");
  await group.getByRole("textbox").press("Enter");
  const nested = group.locator("details").filter({ hasText: "草稿" });
  await expect(nested.locator("summary")).toBeFocused();
  await nested.locator("summary").press("Shift+F10");
  await page.getByRole("menuitem", { name: "新建文档" }).click();
  await nested.getByRole("textbox").press("Escape");
  await expect(nested.getByRole("textbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /的菜单/ })).toHaveCount(0);
});

test("resize with pointer and keyboard, remember width and clamp on a narrow window", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.locator("#toggle").click();
  const edge = page.getByRole("separator", { name: "文档栏宽度" });
  const box = (await edge.boundingBox())!;
  await page.mouse.move(box.x + 3, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(390, box.y + 40);
  await page.mouse.up();
  await expect(edge).toHaveAttribute("aria-valuenow", "393");
  await edge.press("ArrowLeft");
  await expect(edge).toHaveAttribute("aria-valuenow", "383");
  await page.reload();
  if (await page.locator("#sidebar").evaluate((e) => (e as HTMLElement).inert))
    await page.locator("#toggle").click();
  await expect(edge).toHaveAttribute("aria-valuenow", "383");
  await page.setViewportSize({ width: 480, height: 600 });
  await expect(edge).toHaveAttribute("aria-valuenow", "264");
  await edge.dblclick();
  await expect(edge).toHaveAttribute("aria-valuenow", "185");
});
