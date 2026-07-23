import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import {
  createStaticLauncher,
  createWindowsReadme,
  GENERATED_MARKER,
} from "./generated-files.mjs";

const RESERVED_PATHS = [
  "start.cmd",
  "README-Windows.txt",
  ".web-windows-runtime",
];

function isInside(rootDir, candidate) {
  const relative = path.relative(realpathSync(rootDir), realpathSync(candidate));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function containsMarker(filePath) {
  return (
    statSync(filePath).isFile() &&
    readFileSync(filePath, "utf8").includes(GENERATED_MARKER)
  );
}

function isGeneratedRuntime(runtimeDir) {
  if (!statSync(runtimeDir).isDirectory()) {
    return false;
  }
  const entries = readdirSync(runtimeDir);
  return (
    entries.length === 1 &&
    entries[0] === "static-server.cjs" &&
    containsMarker(path.join(runtimeDir, "static-server.cjs"))
  );
}

function assertReservedPaths(outputDir) {
  for (const relativePath of RESERVED_PATHS) {
    const targetPath = path.join(outputDir, relativePath);
    if (!existsSync(targetPath)) {
      continue;
    }
    const generated =
      relativePath === ".web-windows-runtime"
        ? isGeneratedRuntime(targetPath)
        : containsMarker(targetPath);
    if (!generated) {
      throw new Error(`Project owns reserved path: ${relativePath}`);
    }
  }
}

function applyStagedFiles(outputDir, stageDir) {
  const backupDir = path.join(stageDir, "backup");
  const newDir = path.join(stageDir, "new");
  mkdirSync(backupDir);
  const backedUp = [];
  const installed = [];

  try {
    for (const relativePath of RESERVED_PATHS) {
      const targetPath = path.join(outputDir, relativePath);
      const backupPath = path.join(backupDir, relativePath);
      const newPath = path.join(newDir, relativePath);
      if (existsSync(targetPath)) {
        mkdirSync(path.dirname(backupPath), { recursive: true });
        renameSync(targetPath, backupPath);
        backedUp.push(relativePath);
      }
      renameSync(newPath, targetPath);
      installed.push(relativePath);
    }
  } catch (error) {
    for (const relativePath of installed.reverse()) {
      rmSync(path.join(outputDir, relativePath), { force: true, recursive: true });
    }
    for (const relativePath of backedUp.reverse()) {
      const backupPath = path.join(backupDir, relativePath);
      if (existsSync(backupPath)) {
        renameSync(backupPath, path.join(outputDir, relativePath));
      }
    }
    throw error;
  }
}

export function enhanceStaticOutput({
  host,
  outputDir,
  port,
  rootDir,
  runtimeSourcePath,
  spa,
}) {
  if (!isInside(rootDir, outputDir)) {
    throw new Error("Static output must be inside the project root");
  }
  if (!existsSync(path.join(outputDir, "index.html"))) {
    throw new Error(`Static output has no index.html: ${outputDir}`);
  }
  assertReservedPaths(outputDir);

  const stageDir = mkdtempSync(
    path.join(outputDir, ".web-windows-packager-stage-"),
  );
  try {
    const newDir = path.join(stageDir, "new");
    const runtimeDir = path.join(newDir, ".web-windows-runtime");
    mkdirSync(runtimeDir, { recursive: true });
    writeFileSync(
      path.join(newDir, "start.cmd"),
      createStaticLauncher({ host, port, spa }),
    );
    writeFileSync(
      path.join(newDir, "README-Windows.txt"),
      createWindowsReadme({ host, mode: "static", port }),
    );
    cpSync(runtimeSourcePath, path.join(runtimeDir, "static-server.cjs"));
    applyStagedFiles(outputDir, stageDir);
  } finally {
    rmSync(stageDir, { force: true, recursive: true });
  }
}
