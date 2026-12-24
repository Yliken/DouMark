/** Public API available as `doumark` inside a local .js plugin (no browser globals). */
export type Slot = "sidebar" | "bottom" | "workspace";
export type Access = "none" | "read" | "edit";
export interface Invocation {
  value: string;
  document?: { text: string; from: number; to: number };
}
export interface Edit {
  from: number;
  to: number;
  insert: string;
}
export interface Control {
  label: string;
  command: string;
  input?: boolean;
}
export interface Panel {
  slot: Slot;
  title: string;
  text: string;
  controls: Control[];
}
export interface PluginAPI {
  command(
    id: string,
    label: string,
    access: Access,
    run: (ctx: Invocation) => Edit | void,
  ): void;
  edit(id: string, label: string, run: (ctx: Invocation) => Edit | void): void;
  status(text: string): void;
  view(panel: Panel): void;
}
declare global {
  const doumark: PluginAPI;
}
export interface Output {
  commands: { id: string; label: string; access: Access }[];
  status: string;
  panels: Panel[];
  edit?: Edit;
}
