// Baut die Web-Dateien für das Release: dist/thinkkira-loader.js und dist/thinkkira-loader.css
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
copyFileSync("src/loader.css", "dist/thinkkira-loader.css");
console.log("Web-Dateien gebaut: dist/thinkkira-loader.js, dist/thinkkira-loader.css");
