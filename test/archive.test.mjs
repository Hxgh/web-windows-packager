import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { unzipSync } from "fflate";

import {
  createDeliveryArchive,
  deliveryNameFromPackage,
  formatLocalTimestamp,
} from "../src/archive.mjs";

function createRoot(t) {
  const rootDir = mkdtempSync(path.join(os.tmpdir(), "wwp-archive-"));
  t.after(() => rmSync(rootDir, { force: true, recursive: true }));
  return rootDir;
}

function write(filePath, content = "fixture") {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, content);
}

function unzip(archivePath) {
  return unzipSync(readFileSync(archivePath));
}

const FIXED_NOW = new Date(2026, 7, 12, 15, 30, 45, 999); // 2026-08-12 15:30:45 local

test("formatLocalTimestamp uses local time with zero padding, minute precision", () => {
  assert.equal(formatLocalTimestamp(FIXED_NOW), "202608121530");
  assert.equal(
    formatLocalTimestamp(new Date(2026, 0, 5, 9, 7, 59)),
    "202601050907",
  );
  assert.equal(
    formatLocalTimestamp(new Date(2026, 11, 31, 23, 59, 59)),
    "202612312359",
  );
});

test("deliveryNameFromPackage keeps scopes and rejects unsafe names", () => {
  assert.equal(deliveryNameFromPackage("app"), "app");
  assert.equal(deliveryNameFromPackage("@scope/app"), "scope-app");
  assert.throws(() => deliveryNameFromPackage(""), /name/);
  assert.throws(() => deliveryNameFromPackage("@scope/"), /Invalid scoped/);
  assert.throws(() => deliveryNameFromPackage("a/b"), /Windows delivery name/);
  assert.throws(() => deliveryNameFromPackage("CON"), /Windows delivery name/);
  assert.throws(() => deliveryNameFromPackage("bad:name"), /Windows delivery name/);
});

test("createDeliveryArchive writes name-v<local-minutes>.zip with a same-name root", (t) => {
  const rootDir = createRoot(t);
  write(path.join(rootDir, "package.json"), JSON.stringify({ name: "@scope/app" }));
  const sourceDir = path.join(rootDir, "dist");
  write(path.join(sourceDir, "index.html"), "<main>fixture</main>\n");
  write(path.join(sourceDir, "assets", "app.bin"), Buffer.from([0, 1, 2, 255]));
  mkdirSync(path.join(sourceDir, "empty-dir"));

  const result = createDeliveryArchive({ rootDir, sourceDir, now: FIXED_NOW });

  assert.equal(result.archiveName, "scope-app-v202608121530.zip");
  assert.equal(result.rootName, "scope-app-v202608121530");
  assert.equal(
    result.archivePath,
    path.join(rootDir, "scope-app-v202608121530.zip"),
  );

  const entries = unzip(result.archivePath);
  assert.deepEqual(Object.keys(entries).sort(), [
    "scope-app-v202608121530/",
    "scope-app-v202608121530/assets/",
    "scope-app-v202608121530/assets/app.bin",
    "scope-app-v202608121530/empty-dir/",
    "scope-app-v202608121530/index.html",
  ]);
  assert.equal(
    Buffer.from(entries["scope-app-v202608121530/index.html"]).toString("utf8"),
    "<main>fixture</main>\n",
  );
  assert.deepEqual(
    Buffer.from(entries["scope-app-v202608121530/assets/app.bin"]),
    Buffer.from([0, 1, 2, 255]),
  );
});

test("createDeliveryArchive skips macOS metadata and leaves no temp files", (t) => {
  const rootDir = createRoot(t);
  write(path.join(rootDir, "package.json"), JSON.stringify({ name: "app" }));
  const sourceDir = path.join(rootDir, "dist");
  write(path.join(sourceDir, "index.html"), "x");
  write(path.join(sourceDir, ".DS_Store"), "meta");
  write(path.join(sourceDir, "._asset"), "meta");
  write(path.join(sourceDir, "__MACOSX", "nested"), "meta");

  const result = createDeliveryArchive({ rootDir, sourceDir, now: FIXED_NOW });
  const entries = unzip(result.archivePath);

  assert.deepEqual(Object.keys(entries).sort(), [
    "app-v202608121530/",
    "app-v202608121530/index.html",
  ]);
  assert.deepEqual(
    readdirSync(rootDir)
      .filter((entry) => entry.startsWith(".web-windows-packager-tmp-"))
      .sort(),
    [],
  );
});

test("createDeliveryArchive refuses to overwrite an existing archive", (t) => {
  const rootDir = createRoot(t);
  write(path.join(rootDir, "package.json"), JSON.stringify({ name: "app" }));
  const sourceDir = path.join(rootDir, "dist");
  write(path.join(sourceDir, "index.html"), "first");

  createDeliveryArchive({ rootDir, sourceDir, now: FIXED_NOW });
  const archivePath = path.join(rootDir, "app-v202608121530.zip");
  const before = readFileSync(archivePath);

  write(path.join(sourceDir, "index.html"), "changed");
  assert.throws(
    () => createDeliveryArchive({ rootDir, sourceDir, now: FIXED_NOW }),
    /already exists/,
  );
  assert.deepEqual(readFileSync(archivePath), before);
});

test("createDeliveryArchive rejects symbolic links inside the output", (t) => {
  const rootDir = createRoot(t);
  write(path.join(rootDir, "package.json"), JSON.stringify({ name: "app" }));
  const sourceDir = path.join(rootDir, "dist");
  write(path.join(sourceDir, "index.html"), "x");
  write(path.join(sourceDir, "real.txt"), "real");
  symlinkSync(path.join(sourceDir, "real.txt"), path.join(sourceDir, "link.txt"));

  assert.throws(
    () => createDeliveryArchive({ rootDir, sourceDir, now: FIXED_NOW }),
    /symbolic link/i,
  );
  assert.deepEqual(
    readdirSync(rootDir)
      .filter((entry) => entry.startsWith(".web-windows-packager-tmp-"))
      .sort(),
    [],
  );
});

test("createDeliveryArchive reports missing package.json or missing output", (t) => {
  const rootDir = createRoot(t);
  const sourceDir = path.join(rootDir, "dist");
  write(path.join(sourceDir, "index.html"), "x");

  assert.throws(
    () => createDeliveryArchive({ rootDir, sourceDir, now: FIXED_NOW }),
    /Missing package\.json/,
  );

  write(path.join(rootDir, "package.json"), JSON.stringify({ name: "app" }));
  assert.throws(
    () =>
      createDeliveryArchive({
        rootDir,
        sourceDir: path.join(rootDir, "nope"),
        now: FIXED_NOW,
      }),
    /Missing output to archive/,
  );
});
