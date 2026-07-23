import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const outputDir = path.join(rootDir, "site-output");
rmSync(outputDir, { force: true, recursive: true });
mkdirSync(path.join(outputDir, "unusual-assets"), { recursive: true });
writeFileSync(
  path.join(outputDir, "index.html"),
  "<!doctype html><main>static fixture</main>\n",
);
writeFileSync(
  path.join(outputDir, "unusual-assets", "app.js"),
  "console.log('static fixture');\n",
);
