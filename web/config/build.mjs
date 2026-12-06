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
await build({
  entryPoints: ["src/designer.js"],
  bundle: true,
  format: "esm",
  minify: true,
  target: "es2020",
  outfile: "dist/thinkkira-designer.js",
  legalComments: "none",
});
await build({
  entryPoints: ["src/config.js"],
  bundle: true,
  format: "esm",
  minify: true,
  target: "es2020",
  outfile: "dist/thinkkira-config.js",
  legalComments: "none",
});
copyFileSync("src/loader.css", "dist/thinkkira-loader.css");
copyFileSync("src/config.css", "dist/thinkkira-config.css");
copyFileSync("src/designer.css", "dist/thinkkira-designer.css");
console.log("Web-Dateien gebaut: Loader, Designer und Konfigurator");
