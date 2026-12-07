// ThinkKiraSX Designer als eigenes ES-Modul (wie bei ThinkKiraGAT, Meshtastic-Protokoll über USB/Bluetooth)
import { defineConfig } from "vite";
import { nodeShims } from "./m5/node-shims/alias.js";

export default defineConfig({
  resolve: { alias: nodeShims },
  base: "./",
  build: {
    outDir: "dist",
    emptyOutDir: false,
    cssCodeSplit: false,
    lib: {
      entry: "src/designer.js",
      formats: ["es"],
      fileName: () => "thinkkira-designer.js",
      cssFileName: "thinkkira-designer-vite",
    },
    rollupOptions: { output: { codeSplitting: false } },
  },
});
