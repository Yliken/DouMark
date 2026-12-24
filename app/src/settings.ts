import { el } from "./dom";
import { message } from "./files";
const key = "doumark.picture-settings.v1";
const strategies = ["document", "shared", "beside", "custom"] as const;
interface Settings {
  strategy: (typeof strategies)[number];
  folder: string;
}
const defaults: Settings = { strategy: "document", folder: "assets/images" };
function read(): Settings {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "null");
    if (
      value &&
      strategies.includes(value.strategy) &&
      typeof value.folder === "string"
    )
      return value;
  } catch {
    /* Use defaults if local preferences are unavailable. */
  }
  return defaults;
}
function directory(settings: Settings, documentName: string) {
  const stem =
    documentName
      .split(/[\\/]/)
      .pop()!
      .replace(/\.[^.]+$/, "") || "未命名";
  if (settings.strategy === "document") return `${stem}_image`;
  if (settings.strategy === "shared") return "images";
  if (settings.strategy === "beside") return "";
  const path = settings.folder
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/\/$/, "");
  if (
    path.length > 200 ||
    path
      .split("/")
      .some(
        (p) =>
          !p ||
          /^[.]|[. ]$|[<>:"|?*\x00-\x1f]/.test(p) ||
          /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(
            p,
          ),
      )
  )
    throw Error("请输入文档目录下的相对路径，例如 assets/images。");
  return path;
}
export const pictureDirectory = (path: string) => directory(read(), path);
export function openSettings(documentName: string) {
  const dialog = el<HTMLDialogElement>("settings"),
    select = el<HTMLSelectElement>("image-strategy"),
    input = el<HTMLInputElement>("image-folder"),
    preview = el("image-preview");
  const saved = read();
  select.value = saved.strategy;
  input.value = saved.folder;
  const current = (): Settings => ({
    strategy: select.value as Settings["strategy"],
    folder: input.value,
  });
  const update = () => {
    el("custom-folder").hidden = select.value !== "custom";
    input.disabled = select.value !== "custom";
    input.setCustomValidity("");
    try {
      const folder = directory(current(), documentName);
      preview.textContent = `./${folder ? folder + "/" : ""}图片.png`;
    } catch (e) {
      const msg = (e as Error).message;
      input.setCustomValidity(msg);
      preview.textContent = msg;
    }
  };
  select.onchange = input.oninput = update;
  update();
  el("settings-form").onsubmit = (e) => {
    e.preventDefault();
    try {
      localStorage.setItem(key, JSON.stringify(current()));
      dialog.close();
    } catch (err) {
      message(`无法保存设置：${err}`);
    }
  };
  el("cancel-settings").onclick = () => dialog.close();
  dialog.showModal();
}
