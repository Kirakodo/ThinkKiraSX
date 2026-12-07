// Baut die Web-Dateien für das Release: Loader, Designer und Konfigurator (je .js und .css)
import { build } from "esbuild";
import { copyFileSync, mkdirSync } from "node:fs";

mkdirSync("dist", { recursive: true });
await build({
  entryPoints: ["src/loader.js"],
  bundle: true,
  format: "esm",
  minify: true,
  target: "es2020",
  outfile: "dist/thinkkira-loader.js",
  legalComments: "none",
});
// Designer baut Vite (vite.designer.config.js), er braucht das Meshtastic-Protokoll
copyFileSync("src/loader.css", "dist/thinkkira-loader.css");
copyFileSync("src/designer.css", "dist/thinkkira-designer.css");
console.log("Web-Dateien gebaut: Loader, Designer und Konfigurator");
