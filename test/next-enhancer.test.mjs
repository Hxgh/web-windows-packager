import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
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

import { enhanceNextOutput } from "../src/next-enhancer.mjs";

function write(filePath, content = "fixture\n") {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, content);
}

function hash(filePath) {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

function writePeX64(filePath) {
  const bytes = Buffer.alloc(256);
  bytes.write("MZ", 0, "ascii");
  bytes.writeUInt32LE(0x80, 0x3c);
  bytes.write("PE\0\0", 0x80, "binary");
  bytes.writeUInt16LE(0x8664, 0x84);
  bytes.writeUInt16LE(0x20b, 0x98);
  write(filePath, bytes);
}

function createFixture(t) {
  const rootDir = mkdtempSync(path.join(os.tmpdir(), "wwp-next-"));
  const standaloneDir = path.join(rootDir, ".next", "standalone");
  write(path.join(standaloneDir, "server.js"), "console.log('server');\n");
  write(
    path.join(standaloneDir, ".next", "server", "chunk.js"),
    "export const chunk = true;\n",
  );
  write(path.join(rootDir, ".next", "static", "asset.txt"), "static source\n");
  write(path.join(rootDir, "public", "settings.json"), '{"enabled":true}\n');
  t.after(() => rmSync(rootDir, { force: true, recursive: true }));
  return { rootDir, standaloneDir };
}

function baseOptions(fixture) {
  return {
    envFilePath: undefined,
    host: "0.0.0.0",
    port: 8100,
    rootDir: fixture.rootDir,
    standaloneDir: fixture.standaloneDir,
    windowsSharpProvider() {
      throw new Error("Sharp provider must not run without Sharp");
    },
  };
}

test("next enhancement preserves project output and adds runtime support", (t) => {
  const fixture = createFixture(t);
  const serverHash = hash(path.join(fixture.standaloneDir, "server.js"));
  const chunkHash = hash(
    path.join(fixture.standaloneDir, ".next", "server", "chunk.js"),
  );
  const sourceStaticHash = hash(
    path.join(fixture.rootDir, ".next", "static", "asset.txt"),
  );
  const sourcePublicHash = hash(
    path.join(fixture.rootDir, "public", "settings.json"),
  );

  enhanceNextOutput(baseOptions(fixture));

  assert.equal(hash(path.join(fixture.standaloneDir, "server.js")), serverHash);
  assert.equal(
    hash(path.join(fixture.standaloneDir, ".next", "server", "chunk.js")),
    chunkHash,
  );
  assert.equal(
    hash(path.join(fixture.standaloneDir, ".next", "static", "asset.txt")),
    sourceStaticHash,
  );
  assert.equal(
    hash(path.join(fixture.standaloneDir, "public", "settings.json")),
    sourcePublicHash,
  );
  assert.equal(existsSync(path.join(fixture.standaloneDir, "start.cmd")), true);
  assert.equal(
    existsSync(path.join(fixture.standaloneDir, "README-Windows.txt")),
    true,
  );
  assert.equal(existsSync(path.join(fixture.standaloneDir, ".env.local")), false);
});

test("next enhancement keeps project-provided public and static directories", (t) => {
  const fixture = createFixture(t);
  write(path.join(fixture.standaloneDir, "public", "owned.txt"), "owned public\n");
  write(
    path.join(fixture.standaloneDir, ".next", "static", "owned.txt"),
    "owned static\n",
  );

  enhanceNextOutput(baseOptions(fixture));

  assert.deepEqual(readdirSync(path.join(fixture.standaloneDir, "public")), [
    "owned.txt",
  ]);
  assert.deepEqual(
    readdirSync(path.join(fixture.standaloneDir, ".next", "static")),
    ["owned.txt"],
  );
});

test("next enhancement materializes pnpm links and removes the virtual store", (t) => {
  const fixture = createFixture(t);
  const nodeModules = path.join(fixture.standaloneDir, "node_modules");
  const packageDir = path.join(
    nodeModules,
    ".pnpm",
    "plain-package@1.0.0",
    "node_modules",
    "plain-package",
  );
  write(path.join(packageDir, "index.js"), "module.exports = 42;\n");
  mkdirSync(nodeModules, { recursive: true });
  symlinkSync(
    process.platform === "win32"
      ? packageDir
      : path.relative(nodeModules, packageDir),
    path.join(nodeModules, "plain-package"),
    process.platform === "win32" ? "junction" : "dir",
  );

  enhanceNextOutput(baseOptions(fixture));

  const materialized = path.join(nodeModules, "plain-package");
  assert.equal(lstatSync(materialized).isSymbolicLink(), false);
  assert.equal(
    readFileSync(path.join(materialized, "index.js"), "utf8"),
    "module.exports = 42;\n",
  );
  assert.equal(existsSync(path.join(nodeModules, ".pnpm")), false);
});

test("next enhancement preserves transitive pnpm dependency resolution", (t) => {
  const fixture = createFixture(t);
  const nodeModules = path.join(fixture.standaloneDir, "node_modules");
  const virtualStore = path.join(nodeModules, ".pnpm");
  const appModules = path.join(virtualStore, "app@1.0.0", "node_modules");
  const appDir = path.join(appModules, "app");
  const nestedModules = path.join(
    virtualStore,
    "nested@1.0.0",
    "node_modules",
  );
  const nestedDir = path.join(nestedModules, "nested-dependency");
  const leafModules = path.join(virtualStore, "leaf@1.0.0", "node_modules");
  const leafDir = path.join(leafModules, "leaf-dependency");
  const linkType = process.platform === "win32" ? "junction" : "dir";

  write(path.join(appDir, "index.js"), "require('nested-dependency');\n");
  write(
    path.join(nestedDir, "index.js"),
    "require('leaf-dependency');\n",
  );
  write(path.join(leafDir, "index.js"), "module.exports = 42;\n");
  symlinkSync(nestedDir, path.join(appModules, "nested-dependency"), linkType);
  symlinkSync(leafDir, path.join(nestedModules, "leaf-dependency"), linkType);
  symlinkSync(appDir, path.join(nodeModules, "app"), linkType);

  enhanceNextOutput(baseOptions(fixture));

  const materializedLeaf = path.join(
    nodeModules,
    "app",
    "node_modules",
    "nested-dependency",
    "node_modules",
    "leaf-dependency",
    "index.js",
  );
  assert.equal(readFileSync(materializedLeaf, "utf8"), "module.exports = 42;\n");
  assert.equal(existsSync(virtualStore), false);
});

test("next enhancement materializes links nested under the Next output", (t) => {
  const fixture = createFixture(t);
  const packageDir = path.join(
    fixture.standaloneDir,
    "node_modules",
    ".pnpm",
    "nested-package@1.0.0",
    "node_modules",
    "nested-package",
  );
  const nestedModules = path.join(
    fixture.standaloneDir,
    ".next",
    "node_modules",
  );
  write(path.join(packageDir, "index.js"), "module.exports = 'nested';\n");
  mkdirSync(nestedModules, { recursive: true });
  symlinkSync(
    packageDir,
    path.join(nestedModules, "nested-package"),
    process.platform === "win32" ? "junction" : "dir",
  );

  enhanceNextOutput(baseOptions(fixture));

  const materialized = path.join(nestedModules, "nested-package");
  assert.equal(lstatSync(materialized).isSymbolicLink(), false);
  assert.equal(
    readFileSync(path.join(materialized, "index.js"), "utf8"),
    "module.exports = 'nested';\n",
  );
});

test("next enhancement refuses project symlinks outside dependency directories", (t) => {
  const fixture = createFixture(t);
  const sourcePath = path.join(fixture.rootDir, "project-source");
  const linkPath = path.join(fixture.standaloneDir, "public-link");
  write(path.join(sourcePath, "file.txt"), "project source\n");
  symlinkSync(
    sourcePath,
    linkPath,
    process.platform === "win32" ? "junction" : "dir",
  );

  assert.throws(
    () => enhanceNextOutput(baseOptions(fixture)),
    /symbolic link outside node_modules/i,
  );

  assert.equal(lstatSync(linkPath).isSymbolicLink(), true);
  assert.equal(existsSync(path.join(fixture.standaloneDir, "start.cmd")), false);
});

test("next enhancement replaces host Sharp with validated Windows x64 Sharp", (t) => {
  const fixture = createFixture(t);
  const nodeModules = path.join(fixture.standaloneDir, "node_modules");
  write(
    path.join(nodeModules, "sharp", "package.json"),
    JSON.stringify({
      name: "sharp",
      optionalDependencies: { "@img/sharp-win32-x64": "0.34.5" },
      version: "0.34.5",
    }),
  );
  write(
    path.join(nodeModules, "@img", "sharp-darwin-arm64", "package.json"),
    JSON.stringify({ name: "@img/sharp-darwin-arm64", version: "0.34.5" }),
  );
  write(
    path.join(
      nodeModules,
      "@img",
      "sharp-darwin-arm64",
      "lib",
      "sharp-darwin-arm64.node",
    ),
    "host binary",
  );
  const nestedSharpDir = path.join(
    fixture.standaloneDir,
    ".next",
    "node_modules",
    "sharp-traced-copy",
  );
  write(
    path.join(nestedSharpDir, "package.json"),
    JSON.stringify({
      name: "sharp",
      optionalDependencies: { "@img/sharp-win32-x64": "0.34.5" },
      version: "0.34.5",
    }),
  );
  write(
    path.join(
      nestedSharpDir,
      "node_modules",
      "@img",
      "sharp-darwin-arm64",
      "lib",
      "sharp-darwin-arm64.node",
    ),
    "nested host binary",
  );
  const windowsSharpDir = path.join(fixture.rootDir, "prepared-sharp");
  write(
    path.join(windowsSharpDir, "package.json"),
    JSON.stringify({
      cpu: ["x64"],
      name: "@img/sharp-win32-x64",
      os: ["win32"],
      version: "0.34.5",
    }),
  );
  writePeX64(
    path.join(windowsSharpDir, "lib", "sharp-win32-x64.node"),
  );

  enhanceNextOutput({
    ...baseOptions(fixture),
    windowsSharpProvider({ version }) {
      assert.equal(version, "0.34.5");
      return windowsSharpDir;
    },
  });

  assert.equal(
    existsSync(path.join(nodeModules, "@img", "sharp-darwin-arm64")),
    false,
  );
  assert.equal(
    existsSync(
      path.join(
        nodeModules,
        "@img",
        "sharp-win32-x64",
        "lib",
        "sharp-win32-x64.node",
      ),
    ),
    true,
  );
  assert.equal(
    existsSync(
      path.join(
        nestedSharpDir,
        "node_modules",
        "@img",
        "sharp-darwin-arm64",
      ),
    ),
    false,
  );
  assert.equal(
    existsSync(
      path.join(
        nestedSharpDir,
        "node_modules",
        "@img",
        "sharp-win32-x64",
        "lib",
        "sharp-win32-x64.node",
      ),
    ),
    true,
  );
});

test("next enhancement rejects unknown native modules and leaves output untouched", (t) => {
  const fixture = createFixture(t);
  const nativePath = path.join(
    fixture.standaloneDir,
    "node_modules",
    "native-addon",
    "binding.node",
  );
  write(nativePath, "native host binary");
  const before = hash(nativePath);

  assert.throws(
    () => enhanceNextOutput(baseOptions(fixture)),
    /Unsupported native module.*binding\.node/,
  );

  assert.equal(hash(nativePath), before);
  assert.equal(existsSync(path.join(fixture.standaloneDir, "start.cmd")), false);
  assert.equal(
    existsSync(path.join(fixture.standaloneDir, "README-Windows.txt")),
    false,
  );
});

test("next enhancement copies an explicitly selected environment file", (t) => {
  const fixture = createFixture(t);
  const sourceEnvPath = path.join(fixture.rootDir, "runtime-source.env");
  const envFilePath = path.join(fixture.rootDir, "runtime.env");
  writeFileSync(sourceEnvPath, "TEST_RUNTIME_VALUE=fixture\n");
  if (process.platform === "win32") {
    writeFileSync(envFilePath, "TEST_RUNTIME_VALUE=fixture\n");
  } else {
    symlinkSync(sourceEnvPath, envFilePath);
  }

  enhanceNextOutput({ ...baseOptions(fixture), envFilePath });

  assert.equal(
    lstatSync(path.join(fixture.standaloneDir, ".env.local")).isSymbolicLink(),
    false,
  );
  assert.equal(
    readFileSync(path.join(fixture.standaloneDir, ".env.local"), "utf8"),
    "TEST_RUNTIME_VALUE=fixture\n",
  );
  assert.match(
    readFileSync(path.join(fixture.standaloneDir, "start.cmd"), "utf8"),
    /--env-file=\.env\.local/,
  );
});
