import { defineConfig } from "vite";
export default defineConfig({
  clearScreen: false,
  worker: { format: "es" },
  optimizeDeps: {
    include: [
      "quickjs-emscripten-core",
      "@jitl/quickjs-wasmfile-release-sync",
      "@jitl/quickjs-wasmfile-release-sync/emscripten-module",
    ],
  },
  server: { port: 1420, strictPort: true },
  build: { target: "es2022" },
});
