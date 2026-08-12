import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI_PATH = path.join(ROOT_DIR, "src", "cli.mjs");
const PACKAGE_VERSION = JSON.parse(
  readFileSync(path.join(ROOT_DIR, "package.json"), "utf8"),
).version;

function run(args) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd: ROOT_DIR,
    encoding: "utf8",
    env: {},
  });
}

test("CLI help and version do not require a package manager lifecycle", () => {
  const help = run(["--help"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage: web-windows-packager/);
  assert.match(help.stdout, /--mode <auto\|static\|next>/);
  assert.match(help.stdout, /--package-only/);
  assert.match(help.stdout, /<name>-vYYYYMMDDHHmm\.zip/);

  const version = run(["--version"]);
  assert.equal(version.status, 0);
  assert.equal(version.stdout.trim(), PACKAGE_VERSION);
});

test("CLI reports invalid input without a stack trace", () => {
  const result = run(["--unknown"]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^\[web-windows-packager\] Unknown option/m);
  assert.doesNotMatch(result.stderr, /\n\s+at /);
});
