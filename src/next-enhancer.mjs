import {
  cpSync,
  existsSync,
  lstatSync,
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
  createNextLauncher,
  createWindowsReadme,
  GENERATED_MARKER,
} from "./generated-files.mjs";

const GENERATED_FILES = ["start.cmd", "README-Windows.txt"];
const WINDOWS_SHARP_PACKAGE = "@img/sharp-win32-x64";

function isInside(rootDir, candidate) {
  const relative = path.relative(realpathSync(rootDir), realpathSync(candidate));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function assertGeneratedFileCollisions(standaloneDir) {
  for (const relativePath of GENERATED_FILES) {
    const filePath = path.join(standaloneDir, relativePath);
    if (
      existsSync(filePath) &&
      (!statSync(filePath).isFile() ||
        !readFileSync(filePath, "utf8").includes(GENERATED_MARKER))
    ) {
      throw new Error(`Project owns reserved path: ${relativePath}`);
    }
  }
}

function copyDirectoryWhenMissing(sourceDir, targetDir) {
  if (!existsSync(targetDir) && existsSync(sourceDir)) {
    cpSync(sourceDir, targetDir, { dereference: true, recursive: true });
  }
}

function materializeLinks(currentDir, allowedRoot, insideNodeModules = false) {
  if (!existsSync(currentDir)) {
    return;
  }

  for (const entry of readdirSync(currentDir, { withFileTypes: true })) {
    const entryPath = path.join(currentDir, entry.name);
    const stats = lstatSync(entryPath);
    if (stats.isSymbolicLink()) {
      if (!insideNodeModules) {
        throw new Error(
          `Unsupported symbolic link outside node_modules: ${entryPath}`,
        );
      }
      const sourcePath = realpathSync(entryPath);
      if (!isInside(allowedRoot, sourcePath)) {
        throw new Error(`Symbolic link points outside the project: ${entryPath}`);
      }
      const sourceStats = statSync(sourcePath);
      rmSync(entryPath, { force: true, recursive: true });
      cpSync(sourcePath, entryPath, {
        dereference: true,
        recursive: sourceStats.isDirectory(),
      });
      if (sourceStats.isDirectory()) {
        materializeLinks(entryPath, allowedRoot, true);
      }
      continue;
    }
    if (
      stats.isDirectory() &&
      !(insideNodeModules && entry.name === ".pnpm")
    ) {
      materializeLinks(
        entryPath,
        allowedRoot,
        insideNodeModules || entry.name === "node_modules",
      );
    }
  }
}

function removeVirtualStores(currentDir, insideNodeModules = false) {
  if (!existsSync(currentDir)) {
    return;
  }
  for (const entry of readdirSync(currentDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue;
    }
    const entryPath = path.join(currentDir, entry.name);
    if (insideNodeModules && entry.name === ".pnpm") {
      rmSync(entryPath, { force: true, recursive: true });
    } else {
      removeVirtualStores(
        entryPath,
        insideNodeModules || entry.name === "node_modules",
      );
    }
  }
}

function collectFiles(rootDir, predicate, result = []) {
  if (!existsSync(rootDir)) {
    return result;
  }
  for (const entry of readdirSync(rootDir, { withFileTypes: true })) {
    const entryPath = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(entryPath, predicate, result);
    } else if (entry.isSymbolicLink()) {
      throw new Error(`Windows output contains a symbolic link: ${entryPath}`);
    } else if (predicate(entryPath)) {
      result.push(entryPath);
    }
  }
  return result;
}

function readJson(filePath, label) {
  try {
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch (error) {
    throw new Error(`Invalid ${label} package metadata: ${error.message}`);
  }
}

export function validatePe32X64(filePath) {
  const bytes = readFileSync(filePath);
  if (bytes.length < 0x40 || bytes.subarray(0, 2).toString("ascii") !== "MZ") {
    throw new Error(`Not a PE32+ x64 binary: ${filePath}`);
  }
  const peOffset = bytes.readUInt32LE(0x3c);
  if (
    peOffset + 26 > bytes.length ||
    bytes.subarray(peOffset, peOffset + 4).toString("hex") !== "50450000" ||
    bytes.readUInt16LE(peOffset + 4) !== 0x8664 ||
    bytes.readUInt16LE(peOffset + 24) !== 0x20b
  ) {
    throw new Error(`Not a PE32+ x64 binary: ${filePath}`);
  }
}

function validateWindowsSharp(windowsSharpDir, expectedVersion) {
  const metadata = readJson(
    path.join(windowsSharpDir, "package.json"),
    WINDOWS_SHARP_PACKAGE,
  );
  if (
    metadata.name !== WINDOWS_SHARP_PACKAGE ||
    metadata.version !== expectedVersion ||
    !metadata.os?.includes("win32") ||
    !metadata.cpu?.includes("x64")
  ) {
    throw new Error(`Invalid ${WINDOWS_SHARP_PACKAGE} package metadata`);
  }

  const nativeFiles = collectFiles(
    windowsSharpDir,
    (filePath) => filePath.endsWith(".node") || filePath.endsWith(".dll"),
  );
  if (!nativeFiles.some((filePath) => filePath.endsWith(".node"))) {
    throw new Error(`${WINDOWS_SHARP_PACKAGE} contains no native module`);
  }
  for (const filePath of nativeFiles) {
    validatePe32X64(filePath);
  }
}

function replaceSharp(nodeModulesDir, windowsSharpProvider) {
  const sharpPackagePath = path.join(nodeModulesDir, "sharp", "package.json");
  if (!existsSync(sharpPackagePath)) {
    return;
  }

  const sharp = readJson(sharpPackagePath, "sharp");
  const version =
    sharp.optionalDependencies?.[WINDOWS_SHARP_PACKAGE] || sharp.version;
  if (!version) {
    throw new Error("Unable to resolve the Windows Sharp version");
  }

  const windowsSharpDir = windowsSharpProvider({ version });
  validateWindowsSharp(windowsSharpDir, version);

  const imagePackagesDir = path.join(nodeModulesDir, "@img");
  if (existsSync(imagePackagesDir)) {
    for (const entry of readdirSync(imagePackagesDir, { withFileTypes: true })) {
      if (entry.name.startsWith("sharp-")) {
        rmSync(path.join(imagePackagesDir, entry.name), {
          force: true,
          recursive: true,
        });
      }
    }
  }
  mkdirSync(imagePackagesDir, { recursive: true });
  cpSync(
    windowsSharpDir,
    path.join(imagePackagesDir, "sharp-win32-x64"),
    { dereference: true, recursive: true },
  );
}

function assertSupportedNativeModules(standaloneDir) {
  const nativeModules = collectFiles(standaloneDir, (filePath) =>
    filePath.endsWith(".node"),
  );
  const allowedSegment = path.join(
    "node_modules",
    "@img",
    "sharp-win32-x64",
  );
  for (const filePath of nativeModules) {
    if (!filePath.includes(allowedSegment)) {
      throw new Error(
        `Unsupported native module: ${path.relative(standaloneDir, filePath)}`,
      );
    }
  }
}

function swapStandalone(standaloneDir, candidateDir, workDir) {
  const backupDir = path.join(workDir, "original");
  renameSync(standaloneDir, backupDir);
  try {
    renameSync(candidateDir, standaloneDir);
  } catch (error) {
    renameSync(backupDir, standaloneDir);
    throw error;
  }
}

export function enhanceNextOutput({
  envFilePath,
  host,
  port,
  rootDir,
  standaloneDir,
  windowsSharpProvider,
}) {
  if (!isInside(rootDir, standaloneDir)) {
    throw new Error("Next.js standalone output must be inside the project root");
  }
  if (!existsSync(path.join(standaloneDir, "server.js"))) {
    throw new Error(`Missing Next.js standalone server.js: ${standaloneDir}`);
  }
  if (envFilePath && !existsSync(envFilePath)) {
    throw new Error(`Environment file does not exist: ${envFilePath}`);
  }
  assertGeneratedFileCollisions(standaloneDir);

  const workDir = mkdtempSync(
    path.join(path.dirname(standaloneDir), ".web-windows-packager-stage-"),
  );
  const candidateDir = path.join(workDir, "standalone");

  try {
    cpSync(standaloneDir, candidateDir, {
      recursive: true,
      verbatimSymlinks: true,
    });
    copyDirectoryWhenMissing(
      path.join(rootDir, ".next", "static"),
      path.join(candidateDir, ".next", "static"),
    );
    copyDirectoryWhenMissing(
      path.join(rootDir, "public"),
      path.join(candidateDir, "public"),
    );

    const nodeModulesDir = path.join(candidateDir, "node_modules");
    materializeLinks(candidateDir, rootDir);
    removeVirtualStores(candidateDir);
    replaceSharp(nodeModulesDir, windowsSharpProvider);
    assertSupportedNativeModules(candidateDir);

    writeFileSync(
      path.join(candidateDir, "start.cmd"),
      createNextLauncher({ envFile: Boolean(envFilePath), host, port }),
    );
    writeFileSync(
      path.join(candidateDir, "README-Windows.txt"),
      createWindowsReadme({ host, mode: "next", port }),
    );
    if (envFilePath) {
      cpSync(envFilePath, path.join(candidateDir, ".env.local"));
    }

    swapStandalone(standaloneDir, candidateDir, workDir);
  } finally {
    rmSync(workDir, { force: true, recursive: true });
  }
}
