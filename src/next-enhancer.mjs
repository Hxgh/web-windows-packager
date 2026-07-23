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

function assertDependencyLinksStayInside(currentDir, allowedRoot) {
  for (const entry of readdirSync(currentDir, { withFileTypes: true })) {
    const entryPath = path.join(currentDir, entry.name);
    const stats = lstatSync(entryPath);
    if (stats.isSymbolicLink()) {
      if (!isInside(allowedRoot, realpathSync(entryPath))) {
        throw new Error(`Symbolic link points outside the project: ${entryPath}`);
      }
    } else if (stats.isDirectory()) {
      assertDependencyLinksStayInside(entryPath, allowedRoot);
    }
  }
}

function packageDependencyRoot(packageDir) {
  const parentDir = path.dirname(packageDir);
  if (
    path.basename(parentDir).startsWith("@") &&
    path.basename(path.dirname(parentDir)) === "node_modules"
  ) {
    return path.dirname(parentDir);
  }
  return path.basename(parentDir) === "node_modules" ? parentDir : undefined;
}

function dependencyLinks(packageDir) {
  const dependencyRoot = packageDependencyRoot(packageDir);
  if (!dependencyRoot) {
    return [];
  }

  const links = [];
  for (const entry of readdirSync(dependencyRoot, { withFileTypes: true })) {
    const entryPath = path.join(dependencyRoot, entry.name);
    const candidates =
      entry.name.startsWith("@") && entry.isDirectory()
        ? readdirSync(entryPath).map((name) => path.join(entryPath, name))
        : [entryPath];
    for (const candidate of candidates) {
      if (lstatSync(candidate).isSymbolicLink()) {
        links.push({
          relativePath: path.relative(dependencyRoot, candidate),
          sourcePath: realpathSync(candidate),
        });
      }
    }
  }
  return links;
}

function materializePackage(
  sourcePath,
  targetPath,
  allowedRoot,
  ancestors = new Set(),
) {
  assertDependencyLinksStayInside(sourcePath, allowedRoot);
  cpSync(sourcePath, targetPath, { dereference: true, recursive: true });

  const nextAncestors = new Set(ancestors).add(sourcePath);
  for (const dependency of dependencyLinks(sourcePath)) {
    if (nextAncestors.has(dependency.sourcePath)) {
      continue;
    }
    materializePackage(
      dependency.sourcePath,
      path.join(targetPath, "node_modules", dependency.relativePath),
      allowedRoot,
      nextAncestors,
    );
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
      if (sourceStats.isDirectory()) {
        materializePackage(sourcePath, entryPath, allowedRoot);
        materializeLinks(entryPath, allowedRoot, true);
      } else {
        cpSync(sourcePath, entryPath);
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

function replaceSharpPackages(standaloneDir, windowsSharpProvider) {
  const packageFiles = collectFiles(
    standaloneDir,
    (filePath) => path.basename(filePath) === "package.json",
  );
  const sharpPackages = [];
  for (const packageFile of packageFiles) {
    let metadata;
    try {
      metadata = JSON.parse(readFileSync(packageFile, "utf8"));
    } catch {
      continue;
    }
    if (metadata.name === "sharp") {
      sharpPackages.push({
        packageDir: path.dirname(packageFile),
        version:
          metadata.optionalDependencies?.[WINDOWS_SHARP_PACKAGE] ||
          metadata.version,
      });
    }
  }

  const preparedPackages = new Map();
  for (const sharp of sharpPackages) {
    if (!sharp.version) {
      throw new Error("Unable to resolve the Windows Sharp version");
    }
    if (!preparedPackages.has(sharp.version)) {
      const windowsSharpDir = windowsSharpProvider({ version: sharp.version });
      validateWindowsSharp(windowsSharpDir, sharp.version);
      preparedPackages.set(sharp.version, windowsSharpDir);
    }

    const localImagePackagesDir = path.join(
      sharp.packageDir,
      "node_modules",
      "@img",
    );
    const imagePackagesDir = existsSync(localImagePackagesDir)
      ? localImagePackagesDir
      : path.join(path.dirname(sharp.packageDir), "@img");
    if (existsSync(imagePackagesDir)) {
      for (const entry of readdirSync(imagePackagesDir, {
        withFileTypes: true,
      })) {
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
      preparedPackages.get(sharp.version),
      path.join(imagePackagesDir, "sharp-win32-x64"),
      { dereference: true, recursive: true },
    );
  }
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

    materializeLinks(candidateDir, rootDir);
    removeVirtualStores(candidateDir);
    replaceSharpPackages(candidateDir, windowsSharpProvider);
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
