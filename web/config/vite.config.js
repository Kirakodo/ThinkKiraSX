// ThinkKiraSX Konfigurator (vom ThinkKiraM5 übernommen, Meshtastic-Protokoll + Kira-Befehle)
// Build als einzelnes ES-Modul + CSS für die Einbettung in die KeyLink-Seite.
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
      entry: "m5/main.js",
      formats: ["es"],
      fileName: () => "thinkkira-config.js",
      cssFileName: "thinkkira-config",
    },
    rollupOptions: { output: { codeSplitting: false } },
  },
});
