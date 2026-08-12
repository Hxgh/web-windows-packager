import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";

import { zipSync } from "fflate";

const WINDOWS_FORBIDDEN_CHARS = /[\\/:*?"<>|\u0000-\u001f]/;
const WINDOWS_RESERVED_NAME = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\..*)?$/i;

function pad(value) {
  return String(value).padStart(2, "0");
}

export function formatLocalTimestamp(date) {
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(
    date.getDate(),
  )}${pad(date.getHours())}${pad(date.getMinutes())}`;
}

export function readPackageName(rootDir) {
  const packagePath = path.join(rootDir, "package.json");
  if (!existsSync(packagePath)) {
    throw new Error(`Missing package.json for the delivery archive: ${rootDir}`);
  }
  let metadata;
  try {
    metadata = JSON.parse(readFileSync(packagePath, "utf8"));
  } catch (error) {
    throw new Error(`Invalid package.json: ${error.message}`);
  }
  if (typeof metadata.name !== "string" || metadata.name.length === 0) {
    throw new Error("package.json must declare a non-empty name");
  }
  return metadata.name;
}

export function deliveryNameFromPackage(packageName) {
  if (typeof packageName !== "string" || packageName.length === 0) {
    throw new Error("package.json name is required for the delivery archive");
  }

  let name = packageName;
  if (name.startsWith("@")) {
    const slash = name.indexOf("/");
    const scope = name.slice(1, slash);
    const rest = name.slice(slash + 1);
    if (slash < 1 || scope.length === 0 || rest.length === 0) {
      throw new Error(`Invalid scoped package name: ${packageName}`);
    }
    name = `${scope}-${rest}`;
  }

  if (
    name.length === 0 ||
    name === "." ||
    name === ".." ||
    WINDOWS_FORBIDDEN_CHARS.test(name) ||
    name.endsWith(".") ||
    name.endsWith(" ") ||
    WINDOWS_RESERVED_NAME.test(name)
  ) {
    throw new Error(
      `Package name is not usable as a Windows delivery name: ${packageName}`,
    );
  }
  return name;
}

function shouldSkipEntry(relativePath) {
  const segments = relativePath.split("/");
  const base = segments[segments.length - 1] ?? "";
  if (base === ".DS_Store") {
    return true;
  }
  if (base.startsWith("._")) {
    return true;
  }
  if (segments.includes("__MACOSX")) {
    return true;
  }
  if (relativePath.startsWith(".web-windows-packager-stage-")) {
    return true;
  }
  return false;
}

function collectEntries(sourceDir, rootName) {
  const directoryEntries = [`${rootName}/`];
  const fileEntries = [];

  const walk = (currentDir) => {
    const entries = readdirSync(currentDir, { withFileTypes: true });
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const absolutePath = path.join(currentDir, entry.name);
      const relativePath = path
        .relative(sourceDir, absolutePath)
        .split(path.sep)
        .join("/");
      if (shouldSkipEntry(relativePath)) {
        continue;
      }
      const stats = lstatSync(absolutePath);
      if (stats.isSymbolicLink()) {
        throw new Error(`Refusing to package symbolic link: ${relativePath}`);
      }
      if (stats.isDirectory()) {
        directoryEntries.push(`${rootName}/${relativePath}/`);
        walk(absolutePath);
      } else if (stats.isFile()) {
        fileEntries.push({
          absolutePath,
          relativePath: `${rootName}/${relativePath}`,
        });
      } else {
        throw new Error(`Unsupported entry in output: ${relativePath}`);
      }
    }
  };

  walk(sourceDir);
  return { directoryEntries, fileEntries };
}

function writeArchive(archivePath, { directoryEntries, fileEntries }) {
  const data = {};
  for (const directoryEntry of directoryEntries) {
    data[directoryEntry] = new Uint8Array(0);
  }
  for (const file of fileEntries) {
    const stats = statSync(file.absolutePath);
    data[file.relativePath] = [
      readFileSync(file.absolutePath),
      { mtime: stats.mtime },
    ];
  }

  const temporaryPath = path.join(
    path.dirname(archivePath),
    `.web-windows-packager-tmp-${randomBytes(8).toString("hex")}.zip`,
  );
  try {
    writeFileSync(temporaryPath, zipSync(data));
    renameSync(temporaryPath, archivePath);
  } catch (error) {
    rmSync(temporaryPath, { force: true });
    throw error;
  }
}

export function createDeliveryArchive({
  rootDir,
  sourceDir,
  now = new Date(),
}) {
  if (!existsSync(sourceDir)) {
    throw new Error(`Missing output to archive: ${sourceDir}`);
  }

  const packageName = readPackageName(rootDir);
  const deliveryName = deliveryNameFromPackage(packageName);
  const timestamp = formatLocalTimestamp(now);
  const archiveName = `${deliveryName}-v${timestamp}.zip`;
  const rootName = `${deliveryName}-v${timestamp}`;
  const archivePath = path.join(rootDir, archiveName);

  if (existsSync(archivePath)) {
    throw new Error(`Delivery archive already exists: ${archiveName}`);
  }

  const entries = collectEntries(sourceDir, rootName);
  writeArchive(archivePath, entries);
  return { archiveName, archivePath, rootName };
}
