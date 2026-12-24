import light from "./themes/light.json";
import dark from "./themes/dark.json";
import apricot from "./themes/apricot.json";
import tide from "./themes/tide.json";
import slate from "./themes/slate.json";
import plum from "./themes/plum.json";
import { el } from "./dom";
import { message } from "./files";
const palettes = { light, dark, apricot, tide, slate, plum };
export type ThemeKey = keyof typeof palettes | "custom";
const hasPalette = (key: string): key is keyof typeof palettes =>
  Object.hasOwn(palettes, key);
export const builtinThemes = (
  Object.keys(palettes) as (keyof typeof palettes)[]
).map((key) => ({ key, label: palettes[key].name }));
const colors = [
  "paper",
  "ink",
  "heading",
  "accent",
  "nav",
  "selection",
  "border",
] as const;
export function applyTheme(raw: unknown) {
  if (!raw || typeof raw !== "object") throw Error("无效主题");
  const v = raw as Record<string, unknown>;
  const theme = { ...light, ...v };
  for (const k of colors)
    if (
      typeof theme[k] !== "string" ||
      !/^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(theme[k])
    )
      throw Error(`无效颜色：${k}`);
  if (
    typeof theme.font !== "string" ||
    !/^[-\p{L}\d ,"']{1,160}$/u.test(theme.font) ||
    !Number.isFinite(theme.gap) ||
    theme.gap < 4 ||
    theme.gap > 64 ||
    !["light", "dark"].includes(theme.scheme)
  )
    throw Error("主题字体、间距或明暗模式无效");
  const css = document.documentElement.style;
  for (const k of [...colors, "font"] as const)
    css.setProperty("--" + k, theme[k]);
  css.setProperty("--gap", theme.gap + "px");
  css.colorScheme = theme.scheme;
  return theme;
}
export function initThemes() {
  const file = el<HTMLInputElement>("theme-file");
  const custom = () =>
    JSON.parse(localStorage.getItem("doumark.customTheme") || "{}");
  const apply = (key: ThemeKey) => {
    applyTheme(key === "custom" ? custom() : palettes[key]);
    localStorage.setItem("doumark.theme", key);
  };
  file.onchange = async () => {
    try {
      const f = file.files?.[0];
      if (!f) return;
      if (f.size > 32 * 1024) throw Error("主题文件过大");
      const theme = applyTheme(JSON.parse(await f.text()));
      localStorage.setItem("doumark.customTheme", JSON.stringify(theme));
      apply("custom");
    } catch (e) {
      message(String(e));
    } finally {
      file.value = "";
    }
  };
  try {
    const saved = localStorage.getItem("doumark.theme") || "light";
    if (saved === "custom" && localStorage.getItem("doumark.customTheme"))
      apply("custom");
    else apply(hasPalette(saved) ? saved : "light");
  } catch {
    apply("light");
  }
  return {
    current: () => localStorage.getItem("doumark.theme"),
    hasCustom: () => localStorage.getItem("doumark.customTheme") !== null,
    select: (key: ThemeKey) => {
      try {
        apply(key);
      } catch (e) {
        message(String(e));
      }
    },
    importFile: () => file.click(),
  };
}
