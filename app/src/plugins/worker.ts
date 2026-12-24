import variant from "@jitl/quickjs-wasmfile-release-sync";
import {
  newQuickJSWASMModuleFromVariant,
  newVariant,
} from "quickjs-emscripten-core";
import wasm from "@jitl/quickjs-wasmfile-release-sync/wasm?url";
import type { Invocation } from "./api";
// No host objects, Tauri bridge, DOM, timers, filesystem or network are injected into the guest.
const setup = `const __handlers=new Map(),__commands=[],__panels=new Map();let __status='';
const doumark=Object.freeze({command(id,label,access,fn){if(!['none','read','edit'].includes(access)||typeof fn!=='function'||typeof id!=='string'||__handlers.has(id)||__handlers.size>=40)throw Error('命令注册失败');__handlers.set(id,fn);__commands.push({id,label:String(label),access})},edit(id,label,fn){this.command(id,label,'edit',fn)},status(s){__status=String(s)},view(v){if(!['sidebar','bottom','workspace'].includes(v.slot))throw Error('无效面板');__panels.set(v.slot,v)}});
function __result(edit){return JSON.stringify({commands:__commands,status:__status,panels:[...__panels.values()],edit})}`;
const engine = newQuickJSWASMModuleFromVariant(
  newVariant(variant, {
    wasmLocation: new URL(wasm, self.location.origin).href,
  }),
).then((q) => {
  const ctx = q.newContext();
  ctx.runtime.setMemoryLimit(24 * 1024 * 1024);
  ctx.runtime.setMaxStackSize(512 * 1024);
  return ctx;
});
self.onmessage = async (
  e: MessageEvent<{ script?: string; id?: string; ctx?: Invocation }>,
) => {
  try {
    const vm = await engine;
    const until = Date.now() + 300;
    vm.runtime.setInterruptHandler(() => Date.now() > until);
    const run = (code: string) => {
      const r = vm.evalCode(code, "plugin.js", { type: "global" });
      if (r.error) {
        r.error.dispose();
        throw Error("插件发生错误或超出执行限额");
      }
      return r.value;
    };
    if (e.data.script !== undefined) {
      run(setup).dispose();
      run(e.data.script).dispose();
    }
    const handle = run(
      e.data.id === undefined
        ? "__result()"
        : `__result(__handlers.get(${JSON.stringify(e.data.id)})(${JSON.stringify(e.data.ctx)}))`,
    );
    try {
      const text = vm.getString(handle);
      if (text.length > 1024 * 1024) throw Error("插件返回数据过大");
      self.postMessage({ value: JSON.parse(text) });
    } finally {
      handle.dispose();
    }
  } catch (err) {
    self.postMessage({ error: String(err) });
  }
};
