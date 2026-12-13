// Builds Top Top Lab into one self-contained HTML file: dist-lab/top-top-lab.html
// npm run lab
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = await build({
  entryPoints: [join(here, "lab.ts")], bundle: true, write: false, format: "iife",
  target: "es2020", minify: true, legalComments: "none", loader: { ".txt": "text" },
});
const js = out.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const html = readFileSync(join(here, "index.html"), "utf8").replace("/*BUNDLE*/", () => js);
mkdirSync(join(here, "../../dist-lab"), { recursive: true });
writeFileSync(join(here, "../../dist-lab/top-top-lab.html"), html);
console.log(`dist-lab/top-top-lab.html ${(html.length / 1024).toFixed(1)} KB`);
