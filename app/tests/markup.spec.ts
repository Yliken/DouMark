import { test, expect } from "@playwright/test";
test("rich blocks remain backed by source and tasks are editable", async ({
  page,
}) => {
  await page.goto("/");
  const body = page.locator(".cm-content");
  await expect(body).toBeFocused();
  const raw =
    "> 引用 **重** _斜_\n\n- [ ] 任务\n\n[文档](notes.md) ![未载入](img.png)\n\n|甲|乙|\n|---|---|\n|壹|贰|\n\n```ts\nlet x=1\n```\n\n---\n";
  await page.keyboard.insertText(raw);
  await expect(body.locator(".strong")).toContainText("重");
  await expect(body.locator(".quote")).toBeVisible();
  await expect(body.locator(".link")).toHaveText("文档");
  await expect(body.locator(".picture")).toContainText("未载入");
  await expect(body.locator(".table-cell")).toHaveCount(4);
  await expect(
    body.locator(".code-line").filter({ hasText: "let x=1" }),
  ).toBeVisible();
  await expect(body.locator(".rule")).toHaveCount(2);
  await body.getByRole("checkbox").check();
  await page.locator(".paper.active .paper-mode").click();
  expect(await body.innerText()).toContain("- [x] 任务");
});
test("selection toolbar and keyboard format the selected range only", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".cm-content")).toBeFocused();
  await page.keyboard.insertText("选中我");
  await page.keyboard.press("Shift+Home");
  await expect(page.locator(".format-tools")).toBeVisible();
  await page.getByRole("button", { name: "加粗", exact: true }).click();
  await expect(page.locator(".strong")).toHaveText("选中我");
  await page.locator(".paper.active .paper-mode").click();
  await expect(page.locator(".cm-content")).toHaveText("**选中我**");
  await page.keyboard.press("Control+z");
  await expect(page.locator(".cm-content")).toHaveText("选中我");
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Control+k");
  await page.getByRole("textbox", { name: "链接地址" }).fill("notes.md");
  await page.getByRole("button", { name: "插入链接" }).click();
  await expect(page.locator(".cm-content")).toHaveText("[选中我](notes.md)");
});

test("quote rails span wrapped, empty and nested lines without changing the source", async ({
  page,
}) => {
  await page.setViewportSize({ width: 480, height: 640 });
  await page.goto("/");
  const body = page.locator(".cm-content");
  await expect(body).toBeFocused();
  const raw = [
    "> " + "长句".repeat(46),
    ">",
    "> > 二层",
    "> > 延续",
    "> # 结尾",
    "",
    "正文",
  ];
  await page.keyboard.insertText(raw.join("\n"));
  const rails = body.locator(".cm-line.quote");
  await expect(rails).toHaveCount(5);
  const sizes = await rails.evaluateAll((lines) =>
    lines.map((e) => ({
      depth: getComputedStyle(e).getPropertyValue("--quote-depth"),
      rect: e.getBoundingClientRect().toJSON(),
      rail: getComputedStyle(e, "::before").height,
    })),
  );
  expect(sizes.map((s) => s.depth.trim())).toEqual(["1", "1", "2", "2", "1"]);
  for (const [i, s] of sizes.entries()) {
    expect(parseFloat(s.rail)).toBeCloseTo(s.rect.height, 0);
    if (i) expect(s.rect.top).toBeCloseTo(sizes[i - 1].rect.bottom, 0);
  }
  await page.keyboard.press("Control+Home");
  await expect(rails.first()).toContainText(">");
  await page.locator(".paper-mode").click();
  await expect(body.locator(".cm-line")).toHaveText(raw);
});

test("new inline styles, automatic links, nested markup and literal escapes preserve source", async ({
  page,
}) => {
  await page.goto("/");
  const body = page.locator(".cm-content");
  await expect(body).toBeFocused();
  const raw = [
    "~~旧~~ H~2~O x^2^ ==重点 **甲**==",
    "<https://example.org> www.example.org",
    String.raw`\==字面\== 和 ` + "`==code==`",
    "末尾",
  ];
  await page.keyboard.insertText(raw.join("\n"));
  for (const [cls, value] of [
    ["strike", "旧"],
    ["subscript", "2"],
    ["superscript", "2"],
  ])
    await expect(body.locator("." + cls)).toHaveText(value);
  await expect(body.locator(".cm-line").first()).toHaveText(
    "旧 H2O x2 重点 甲",
  );
  await expect(body.locator(".highlight").first()).toBeVisible();
  await expect(body.locator(".link")).toHaveText([
    "https://example.org",
    "www.example.org",
  ]);
  await expect(body.locator(".cm-line").nth(2)).toHaveText(
    "==字面== 和 ==code==",
  );
  await page.keyboard.press("Control+Home");
  await expect(body.locator(".cm-line").first()).toContainText("~~旧~~");
  await page.locator(".paper-mode").click();
  await expect(body.locator(".cm-line")).toHaveText(raw);
});
