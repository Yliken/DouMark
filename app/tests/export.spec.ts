import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("export captures the whole active paper, not editor chrome or the other split", async ({
  page,
}) => {
  const text =
    "# 旅行笔记\n\n|甲|乙|\n|---|---|\n|一|二|\n\n" +
    "普通段落\n\n".repeat(180) +
    "**末页仍在** ~~旧~~ H~2~O x^3^ ==重点== <https://example.org> `==代码==`\n\n<script>ignored</script>\n\n![外部图](https://example.invalid/image.png)";
  await page.addInitScript((source) => {
    const docs = [
      { path: "C:/左.md", text: "另一份稿纸", expected: "另一份稿纸" },
      { path: "C:/旅行.md", text: source, expected: source },
    ];
    localStorage.setItem(
      "doumark.session.v1",
      JSON.stringify({
        docs,
        panes: [0, 1].map((index) => ({
          index,
          anchor: 0,
          head: 0,
          top: 0,
          source: true,
        })),
        axis: "right",
        active: 1,
        sidebar: false,
      }),
    );
    window.print = () => {
      const paper = document.getElementById("print-export")!;
      (window as any).printResult = [
        paper.querySelector("h1")?.textContent,
        paper.querySelectorAll("p").length,
        paper.querySelector("strong")?.textContent,
        getComputedStyle(document.querySelector("header")!).display,
        getComputedStyle(paper).display,
      ];
    };
  }, text);
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("example.invalid")) requests.push(r.url());
  });
  await page.goto("/");
  await expect(page.locator("#status")).toContainText("旅行.md");
  const choose = async (name: string) => {
    await page.keyboard.press("Alt+f");
    await page.getByRole("menuitem", { name }).click();
  };
  const downloading = page.waitForEvent("download");
  await choose("导出为 HTML…");
  const file = await downloading;
  expect(file.suggestedFilename()).toBe("旅行.html");
  const html = await readFile((await file.path())!, "utf8");
  expect(html).toContain("<h1>旅行笔记</h1>");
  expect(html).toContain("<strong>末页仍在</strong>");
  expect(html).toContain("<table>");
  for (const fragment of [
    "<s>旧</s>",
    "<sub>2</sub>",
    "<sup>3</sup>",
    "<mark>重点</mark>",
    '<a href="https://example.org">',
    "<code>==代码==</code>",
  ])
    expect(html).toContain(fragment);
  expect(html).not.toMatch(/另一份稿纸|<script>|<img|cm-content/);
  await page.emulateMedia({ media: "print" });
  await choose("导出为 PDF…");
  await expect
    .poll(() => page.evaluate(() => (window as any).printResult))
    .toEqual(["旅行笔记", 183, "末页仍在", "none", "block"]);
  await expect(page.locator("#print-export")).toHaveCount(0);
  expect(requests).toEqual([]);
});
