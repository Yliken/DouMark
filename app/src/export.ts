import MarkdownIt from "markdown-it";
import mark from "markdown-it-mark";
import sub from "markdown-it-sub";
import sup from "markdown-it-sup";
import { call, native, type Sheet } from "./files";
import pageStyle from "./export-page.css?inline";

const md = new MarkdownIt({ html: false, linkify: true })
  .use(mark)
  .use(sub)
  .use(sup);
const printRules = `#print-export {display:none}
@media print {
  html, body {display:block!important; height:auto!important; margin:0!important; background:white!important; color-scheme:light}
  body > :not(#print-export) {display:none!important}
  #print-export {display:block!important; margin:0; padding:0}
}`;
let busy = false;

async function localPicture(documentPath: string, relative: string) {
  const bytes = await call<ArrayBuffer>("read_picture", {
    document: documentPath,
    relative: decodeURIComponent(relative),
  });
  const first = new Uint8Array(bytes)[0];
  // read_picture already validates the raster signature and size.
  const mime =
    first === 0x89
      ? "image/png"
      : first === 0xff
        ? "image/jpeg"
        : first === 0x47
          ? "image/gif"
          : "image/webp";
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([bytes], { type: mime }));
  });
}

async function render(source: string, path: string | null) {
  // A template is inert: no image requests while inspecting the renderer output.
  const template = document.createElement("template");
  template.innerHTML = md.render(source);
  for (const link of template.content.querySelectorAll("a")) {
    if (!/^(https?:\/\/|mailto:|#)/i.test(link.getAttribute("href") ?? ""))
      link.removeAttribute("href");
  }
  for (const img of template.content.querySelectorAll("img")) {
    const src = img.getAttribute("src") || "";
    if (/^data:image\/(png|jpeg|gif|webp);base64,/i.test(src)) continue;
    if (native && path && src && !/^(?:[a-z][\w+.-]*:|[/\\])/i.test(src)) {
      try {
        img.src = await localPicture(path, src);
        continue;
      } catch {
        /* Keep the alt text when unreadable. */
      }
    }
    img.replaceWith(document.createTextNode(`[图片：${img.alt || "未嵌入"}]`));
  }
  const article = document.createElement("article");
  article.className = "dm-manuscript";
  article.append(template.content);
  return article;
}
function htmlDocument(title: string, article: HTMLElement) {
  const doc = document.implementation.createHTMLDocument(title);
  doc.documentElement.lang = "zh-CN";
  const charset = doc.createElement("meta");
  charset.setAttribute("charset", "utf-8");
  const policy = doc.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content =
    "default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
  doc.head.prepend(charset, policy);
  const style = doc.createElement("style");
  style.textContent = pageStyle;
  doc.head.append(style);
  doc.body.append(article);
  return "<!doctype html>\n" + doc.documentElement.outerHTML;
}
export async function exportSheet(sheet: Sheet, format: "pdf" | "html") {
  if (busy) throw Error("请先完成当前导出。");
  busy = true;
  const name = sheet.name.replace(/\.(md|markdown|mdown|txt)$/i, "") || "稿纸";
  const sourcePath = sheet.path;
  const style = document.createElement("style");
  let article: HTMLElement | undefined;
  try {
    article = await render(sheet.doc.state.doc.toString(), sourcePath);
    if (format === "html") {
      const html = htmlDocument(name, article);
      if (native)
        await call("export_document", { format, name, sourcePath, html });
      else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(
          new Blob([html], { type: "text/html;charset=utf-8" }),
        );
        a.download = name + ".html";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 3000);
      }
    } else {
      // Print a full snapshot, never the virtualized editor or an inactive pane.
      style.textContent = pageStyle + printRules;
      document.head.append(style);
      article.id = "print-export";
      document.body.append(article);
      await Promise.all(
        Array.from(article.querySelectorAll("img"), (i) =>
          i.decode().catch(() => {}),
        ),
      );
      await document.fonts.ready;
      if (native && navigator.userAgent.includes("Windows"))
        await call("export_document", { format, name, sourcePath, html: null });
      else window.print();
    }
  } finally {
    style.remove();
    article?.remove();
    busy = false;
  }
}
