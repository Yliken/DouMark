import type { Page } from "@playwright/test";

// Exercise the real sidebar and workspace with a small in-memory native folder.
export async function mockFolder(page: Page, files: Record<string, string>) {
  await page.addInitScript((files) => {
    const root = "C:/笔记";
    const entries = Object.entries(files);
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: "main" } },
        transformCallback: () => 1,
        invoke: async (cmd: string, args: { path: string }) => {
          if (cmd === "read_session") {
            const [name, text] = entries[0];
            return JSON.stringify([
              { path: `${root}/${name}`, text, expected: text },
            ]);
          }
          if (cmd === "pick_folder") return root;
          if (cmd === "list_folder") {
            const prefix = args.path + "/";
            const rows = new Map();
            for (const [file] of entries) {
              const path = `${root}/${file}`;
              if (!path.startsWith(prefix)) continue;
              const [name, ...rest] = path.slice(prefix.length).split("/");
              rows.set(name, {
                name,
                path: prefix + name,
                dir: rest.length > 0,
              });
            }
            return [...rows.values()];
          }
          if (cmd === "read_document")
            return {
              path: args.path,
              text: files[args.path.slice(root.length + 1)],
            };
          if (cmd === "save_document") return args.path;
          return null;
        },
      },
    });
  }, files);
}
