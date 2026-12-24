import { initSidebarSize } from "./sidebar-size";
import "./style.css";
import "./explorer.css";
import "./titlebar.css";
import "./menubar.css";
import { undoDepth, redoDepth, selectAll } from "@codemirror/commands";
import { Workspace } from "./workspace";
import { Library, attempt } from "./library";
import { Sheet, call } from "./files";
import { el } from "./dom";
import { initTitlebar } from "./titlebar";
import { initThemes, builtinThemes, type ThemeKey } from "./theme";
import { mountMenubar, type MenuCommand } from "./menubar";
import { openSettings } from "./settings";
import { pickImages } from "./images";
import { format } from "./markup";
import { prefixParagraphs } from "./paragraph";

const ws = new Workspace();
performance.mark("doumark:editable");
const library = new Library(ws);
initSidebarSize();
const themes = initThemes();
attempt(initTitlebar);
const loadPlugins = () =>
  import("./plugins/host").then((m) => m.initPlugins(ws));
let plugins: ReturnType<typeof loadPlugins> | undefined;
const getPlugins = () => (plugins ??= loadPlugins());
requestAnimationFrame(() => setTimeout(() => attempt(getPlugins), 0));

const open = () =>
  attempt(async () => {
    const path = await call<string | null>("pick_file");
    if (path) await ws.open(path);
  });
const save = (copy = false) => attempt(() => ws.active.sheet.save(copy));
const exportActive = (format: "pdf" | "html") => {
  const sheet = ws.active.sheet;
  attempt(async () => (await import("./export")).exportSheet(sheet, format));
};
const view = () => ws.active.paper.view;
const focusPaper = () => view().focus();
const travel = (forward = false) => {
  ws.active.sheet.doc.travel(view(), forward);
  focusPaper();
};
const paragraph = (label: string, prefix: string): MenuCommand => ({
  label,
  run: () => prefixParagraphs(view(), prefix),
});
const inline = (
  label: string,
  mode: string,
  shortcut: string,
): MenuCommand => ({
  label,
  shortcut,
  enabled: () => !view().state.selection.main.empty,
  run: () => format(view(), mode),
});
const theme = (label: string, key: ThemeKey): MenuCommand => ({
  label,
  radio: true,
  checked: () => themes.current() === key,
  enabled: key === "custom" ? themes.hasCustom : undefined,
  run: () => themes.select(key),
});

mountMenubar(
  el("menubar"),
  [
    {
      label: "文件",
      key: "F",
      items: [
        { label: "新建稿纸", run: () => ws.show(new Sheet()) },
        { label: "打开文档…", shortcut: "Ctrl+O", run: open },
        { label: "打开文件夹…", run: () => library.pickFolder() },
        null,
        { label: "保存", shortcut: "Ctrl+S", run: () => save() },
        { label: "另存副本…", shortcut: "Ctrl+Shift+S", run: () => save(true) },
        null,
        { label: "导出为 PDF…", run: () => exportActive("pdf") },
        { label: "导出为 HTML…", run: () => exportActive("html") },
        null,
        { label: "设置…", run: () => openSettings(ws.active.sheet.name) },
      ],
    },
    {
      label: "编辑",
      key: "E",
      items: [
        {
          label: "撤销",
          shortcut: "Ctrl+Z",
          enabled: () => undoDepth(ws.active.sheet.doc.state) > 0,
          run: () => travel(),
        },
        {
          label: "重做",
          shortcut: "Ctrl+Y",
          enabled: () => redoDepth(ws.active.sheet.doc.state) > 0,
          run: () => travel(true),
        },
        null,
        {
          label: "全选正文",
          shortcut: "Ctrl+A",
          run: () => {
            selectAll(view());
            focusPaper();
          },
        },
        { label: "查找文档…", run: () => library.find() },
      ],
    },
    {
      label: "段落",
      key: "P",
      items: [
        paragraph("一级标题", "# "),
        paragraph("二级标题", "## "),
        paragraph("三级标题", "### "),
        paragraph("移除标题标记", ""),
        null,
        paragraph("添加引用", "> "),
      ],
    },
    {
      label: "格式",
      key: "O",
      items: [
        inline("加粗", "**", "Ctrl+B"),
        inline("斜体", "*", "Ctrl+I"),
        inline("插入链接…", "link", "Ctrl+K"),
        { label: "插入图片…", run: () => pickImages(view(), ws.active.sheet) },
      ],
    },
    {
      label: "视图",
      key: "V",
      items: [
        {
          label: "文档栏",
          checked: () => ws.sidebarVisible,
          run: () => library.toggleSidebar(),
        },
        {
          label: "Markdown 原文",
          checked: () => ws.active.paper.source,
          run: () => ws.toggleMode(),
        },
        null,
        {
          label: "在右侧对照当前稿",
          run: () => ws.show(ws.active.sheet, "right"),
        },
        {
          label: "在下方对照当前稿",
          run: () => ws.show(ws.active.sheet, "below"),
        },
        null,
        {
          label: "插件管理…",
          run: () => attempt(async () => (await getPlugins())()),
        },
      ],
    },
    {
      label: "主题",
      key: "T",
      items: [
        ...builtinThemes.map(({ label, key }) => theme(label, key)),
        theme("自定义主题", "custom"),
        null,
        { label: "导入主题 JSON…", run: themes.importFile },
      ],
    },
    {
      label: "帮助",
      key: "H",
      items: [
        {
          label: "快捷键与菜单…",
          run: () => el<HTMLDialogElement>("shortcuts").showModal(),
        },
      ],
    },
  ],
  focusPaper,
);

addEventListener("keydown", (e) => {
  if (
    e.defaultPrevented ||
    e.isComposing ||
    e.altKey ||
    !(e.ctrlKey || e.metaKey) ||
    document.querySelector("dialog[open]")
  )
    return;
  const key = e.key.toLowerCase();
  if (key === "s" || key === "o") {
    e.preventDefault();
    if (key === "s") save(e.shiftKey);
    else open();
  }
});
attempt(() => ws.restore());
