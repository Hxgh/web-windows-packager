#!/usr/bin/env node

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { parseArgs } from "./options.mjs";
import { runPackager } from "./packager.mjs";

const packageJson = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);

const HELP = `Usage: web-windows-packager [options]

Options:
  --mode <auto|static|next>  Build output mode (default: auto)
  --port <1-65535>           Default Windows service port (default: 3000)
  --host <address>           Default bind address (default: 0.0.0.0)
  --build-script <name>      npm or pnpm script to run (default: build)
  --static-dir <path>        Static build output directory (default: dist)
  --env-file <path>          Copy a runtime env file in next mode
  --no-spa                   Disable static SPA fallback
  --package-only             Skip Windows enhancement, only produce the zip
  --help                     Show help
  --version                  Show version

On success a delivery archive is written to the project root as
<name>-vYYYYMMDDHHmm.zip (local time, minute precision; scoped names keep
their scope). An existing archive is never overwritten.
`;

function ensureNodeVersion() {
  const major = Number(process.versions.node.split(".")[0]);
  if (!Number.isInteger(major) || major < 22) {
    throw new Error("Node.js 22 or newer is required");
  }
}

try {
  ensureNodeVersion();
  const args = process.argv.slice(2);
  const options = parseArgs(args);
  if (options.help) {
    process.stdout.write(HELP);
  } else if (options.version) {
    process.stdout.write(`${packageJson.version}\n`);
  } else {
    const result = runPackager({
      args,
      cwd: process.cwd(),
      runtimeSourcePath: fileURLToPath(
        new URL("./runtime/static-server.cjs", import.meta.url),
      ),
    });
    const action = result.packageOnly ? "Packaged" : "Enhanced";
    const lines = [`${action} ${result.mode} output: ${result.outputDir}`];
    if (result.archivePath) {
      lines.push(`Delivery archive: ${result.archivePath}`);
    }
    process.stdout.write(`${lines.join("\n")}\n`);
  }
} catch (error) {
  process.stderr.write(`[web-windows-packager] ${error.message}\n`);
  process.exitCode = 1;
}
