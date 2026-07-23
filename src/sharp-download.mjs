import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const PACKAGE_NAME = "@img/sharp-win32-x64";

function run(command, args, cwd, capture = false) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: capture ? "utf8" : undefined,
    stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit",
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed with ${result.status}`);
  }
  return capture ? result.stdout : undefined;
}

export function verifyPackedTarball(metadata, tempDir, expectedVersion) {
  if (
    !metadata.filename ||
    path.basename(metadata.filename) !== metadata.filename
  ) {
    throw new Error("npm pack returned an invalid filename");
  }
  if (
    metadata.name !== PACKAGE_NAME ||
    metadata.version !== expectedVersion ||
    typeof metadata.integrity !== "string"
  ) {
    throw new Error("npm pack returned unexpected package metadata");
  }

  const tarballPath = path.join(tempDir, metadata.filename);
  if (!existsSync(tarballPath)) {
    throw new Error(`npm pack did not create ${metadata.filename}`);
  }
  const actualIntegrity = `sha512-${createHash("sha512")
    .update(readFileSync(tarballPath))
    .digest("base64")}`;
  if (actualIntegrity !== metadata.integrity) {
    throw new Error(`${PACKAGE_NAME}@${expectedVersion} integrity mismatch`);
  }
  return tarballPath;
}

export function prepareWindowsSharp({ cwd, version }) {
  const tempDir = mkdtempSync(path.join(os.tmpdir(), "web-windows-sharp-"));
  const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";

  try {
    const output = run(
      npmCommand,
      [
        "pack",
        "--json",
        "--pack-destination",
        tempDir,
        `${PACKAGE_NAME}@${version}`,
      ],
      cwd,
      true,
    );
    const packed = JSON.parse(output);
    const tarballPath = verifyPackedTarball(packed[0] || {}, tempDir, version);
    const installDir = path.join(tempDir, "install");
    run(
      npmCommand,
      [
        "install",
        "--prefix",
        installDir,
        "--no-save",
        "--package-lock=false",
        "--ignore-scripts",
        "--force",
        tarballPath,
      ],
      cwd,
    );
    const packageDir = path.join(
      installDir,
      "node_modules",
      "@img",
      "sharp-win32-x64",
    );
    if (!existsSync(packageDir)) {
      throw new Error(`npm did not install ${PACKAGE_NAME}@${version}`);
    }
    return {
      cleanup() {
        rmSync(tempDir, { force: true, recursive: true });
      },
      packageDir,
    };
  } catch (error) {
    rmSync(tempDir, { force: true, recursive: true });
    throw error;
  }
}
