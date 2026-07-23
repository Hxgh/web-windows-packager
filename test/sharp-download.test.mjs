import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { verifyPackedTarball } from "../src/sharp-download.mjs";

test("verifyPackedTarball validates the downloaded tarball integrity", (t) => {
  const tempDir = mkdtempSync(path.join(os.tmpdir(), "wwp-pack-"));
  const filename = "img-sharp-win32-x64-0.34.5.tgz";
  const content = Buffer.from("package bytes");
  writeFileSync(path.join(tempDir, filename), content);
  t.after(() => rmSync(tempDir, { force: true, recursive: true }));

  const integrity = `sha512-${createHash("sha512")
    .update(content)
    .digest("base64")}`;
  assert.equal(
    verifyPackedTarball(
      { filename, integrity, name: "@img/sharp-win32-x64", version: "0.34.5" },
      tempDir,
      "0.34.5",
    ),
    path.join(tempDir, filename),
  );
});

test("verifyPackedTarball rejects traversal, version mismatch, and altered bytes", (t) => {
  const tempDir = mkdtempSync(path.join(os.tmpdir(), "wwp-pack-"));
  const filename = "sharp.tgz";
  writeFileSync(path.join(tempDir, filename), "altered");
  t.after(() => rmSync(tempDir, { force: true, recursive: true }));

  assert.throws(
    () =>
      verifyPackedTarball(
        {
          filename: "../sharp.tgz",
          integrity: "sha512-invalid",
          name: "@img/sharp-win32-x64",
          version: "0.34.5",
        },
        tempDir,
        "0.34.5",
      ),
    /invalid filename/i,
  );
  assert.throws(
    () =>
      verifyPackedTarball(
        {
          filename,
          integrity: "sha512-invalid",
          name: "@img/sharp-win32-x64",
          version: "0.0.0",
        },
        tempDir,
        "0.34.5",
      ),
    /unexpected package metadata/i,
  );
  assert.throws(
    () =>
      verifyPackedTarball(
        {
          filename,
          integrity: "sha512-invalid",
          name: "@img/sharp-win32-x64",
          version: "0.34.5",
        },
        tempDir,
        "0.34.5",
      ),
    /integrity mismatch/i,
  );
});
