export const el = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
export const button = (text: string, fn: () => void, title?: string) => {
  const b = document.createElement("button");
  b.textContent = text;
  b.onclick = fn;
  if (title) b.title = title;
  return b;
};
