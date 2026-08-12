import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { unzipSync } from "fflate";

import {
  detectMode,
  executeCommand,
  runPackager,
} from "../src/packager.mjs";
import { enhanceStaticOutput } from "../src/static-enhancer.mjs";

function createRoot(t) {
  const rootDir = mkdtempSync(path.join(os.tmpdir(), "wwp-packager-"));
  t.after(() => rmSync(rootDir, { force: true, recursive: true }));
  return rootDir;
}

function write(filePath, content = "fixture") {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, content);
}

test("detectMode recognizes exactly one existing framework output", (t) => {
  const staticRoot = createRoot(t);
  write(path.join(staticRoot, "dist", "index.html"));
  assert.equal(detectMode(staticRoot, "dist", "auto"), "static");

  const nextRoot = createRoot(t);
  write(path.join(nextRoot, ".next", "standalone", "server.js"));
  assert.equal(detectMode(nextRoot, "dist", "auto"), "next");
});

test("detectMode rejects ambiguous or missing outputs in auto mode", (t) => {
  const rootDir = createRoot(t);
  assert.throws(() => detectMode(rootDir, "dist", "auto"), /could not detect/i);

  write(path.join(rootDir, "dist", "index.html"));
  write(path.join(rootDir, ".next", "standalone", "server.js"));
  assert.throws(() => detectMode(rootDir, "dist", "auto"), /matches both/i);
  assert.equal(detectMode(rootDir, "dist", "static"), "static");
  assert.equal(detectMode(rootDir, "dist", "next"), "next");
});

test("executeCommand uses the Windows command shell for package manager shims", () => {
  const calls = [];

  executeCommand("pnpm.cmd", ["run", "build"], "C:\\project", "win32", (
    command,
    args,
    options,
  ) => {
    calls.push({ args, command, options });
    return { status: 0 };
  });

  assert.deepEqual(calls, [
    {
      args: ["run", "build"],
      command: "pnpm.cmd",
      options: {
        cwd: "C:\\project",
        env: process.env,
        shell: true,
        stdio: "inherit",
      },
    },
  ]);
});

test("runPackager builds first and enhances the detected static directory", (t) => {
  const rootDir = createRoot(t);
  const calls = [];

  const result = runPackager({
    args: ["--mode", "static", "--port", "8000"],
    cwd: rootDir,
    environment: {
      npm_config_user_agent: "pnpm/10.30.3 npm/? node/v22.0.0",
      npm_lifecycle_event: "build:windows",
    },
    platform: "linux",
    prepareSharp() {
      throw new Error("not used");
    },
    runCommand(command, args) {
      calls.push(["build", command, args]);
      write(path.join(rootDir, "dist", "index.html"));
    },
    runtimeSourcePath: "/runtime/static-server.cjs",
    staticEnhancer(options) {
      calls.push(["enhance", options.outputDir, options.port]);
    },
    nextEnhancer() {
      throw new Error("not used");
    },
    archive(options) {
      calls.push(["archive", options.rootDir, options.sourceDir]);
      return { archivePath: "/archive/static.zip" };
    },
  });

  assert.deepEqual(calls, [
    ["build", "pnpm", ["run", "build"]],
    ["enhance", path.join(rootDir, "dist"), 8000],
    ["archive", rootDir, path.join(rootDir, "dist")],
  ]);
  assert.deepEqual(result, {
    archivePath: "/archive/static.zip",
    mode: "static",
    outputDir: path.join(rootDir, "dist"),
  });
});

test("runPackager cleans downloaded Sharp resources after Next enhancement", (t) => {
  const rootDir = createRoot(t);
  let cleanupCount = 0;
  write(path.join(rootDir, ".next", "standalone", "server.js"));

  const result = runPackager({
    args: ["--mode", "next"],
    cwd: rootDir,
    environment: {
      npm_config_user_agent: "npm/11.0.0 node/v22.0.0",
      npm_lifecycle_event: "build:windows",
    },
    platform: "linux",
    prepareSharp({ version }) {
      assert.equal(version, "1.2.3");
      return {
        cleanup() {
          cleanupCount += 1;
        },
        packageDir: "/prepared/sharp",
      };
    },
    runCommand() {},
    runtimeSourcePath: "/runtime/static-server.cjs",
    staticEnhancer() {
      throw new Error("not used");
    },
    nextEnhancer({ windowsSharpProvider }) {
      assert.equal(windowsSharpProvider({ version: "1.2.3" }), "/prepared/sharp");
    },
    archive(options) {
      assert.equal(options.rootDir, rootDir);
      assert.equal(
        options.sourceDir,
        path.join(rootDir, ".next", "standalone"),
      );
      return { archivePath: "/archive/next.zip" };
    },
  });

  assert.equal(cleanupCount, 1);
  assert.equal(result.archivePath, "/archive/next.zip");
});

test("runPackager package-only skips enhancement and archives the output", (t) => {
  const rootDir = createRoot(t);
  const calls = [];

  const result = runPackager({
    args: ["--mode", "static", "--package-only"],
    cwd: rootDir,
    environment: {
      npm_config_user_agent: "pnpm/10.30.3 npm/? node/v22.0.0",
      npm_lifecycle_event: "build:windows",
    },
    platform: "linux",
    prepareSharp() {
      throw new Error("not used");
    },
    runCommand(command, args) {
      calls.push(["build", command, args]);
      write(path.join(rootDir, "dist", "index.html"));
    },
    runtimeSourcePath: "/runtime/static-server.cjs",
    staticEnhancer() {
      calls.push(["enhance"]);
    },
    nextEnhancer() {
      throw new Error("not used");
    },
    archive(options) {
      calls.push(["archive", options.rootDir, options.sourceDir]);
      return { archivePath: "/archive/plain.zip" };
    },
  });

  assert.deepEqual(calls, [
    ["build", "pnpm", ["run", "build"]],
    ["archive", rootDir, path.join(rootDir, "dist")],
  ]);
  assert.deepEqual(result, {
    archivePath: "/archive/plain.zip",
    mode: "static",
    outputDir: path.join(rootDir, "dist"),
    packageOnly: true,
  });
});

test("runPackager propagates archive failures", (t) => {
  const rootDir = createRoot(t);
  write(path.join(rootDir, "dist", "index.html"));

  assert.throws(
    () =>
      runPackager({
        args: ["--mode", "static", "--package-only"],
        cwd: rootDir,
        environment: {
          npm_config_user_agent: "pnpm/10.30.3 npm/? node/v22.0.0",
          npm_lifecycle_event: "build:windows",
        },
        platform: "linux",
        prepareSharp() {
          throw new Error("not used");
        },
        runCommand() {},
        runtimeSourcePath: "/runtime/static-server.cjs",
        staticEnhancer() {
          throw new Error("not used");
        },
        nextEnhancer() {
          throw new Error("not used");
        },
        archive() {
          throw new Error("archive exploded");
        },
      }),
    /archive exploded/,
  );
});

test("runPackager produces a fixed-format archive after enhancement", (t) => {
  const rootDir = createRoot(t);
  write(
    path.join(rootDir, "package.json"),
    JSON.stringify({ name: "@scope/app" }),
  );
  const runtimeSourcePath = path.join(rootDir, "runtime.cjs");
  write(
    runtimeSourcePath,
    "// Generated by web-windows-packager\nconsole.log('runtime');\n",
  );
  const now = new Date(2026, 7, 12, 15, 30, 0, 0);

  const result = runPackager({
    args: ["--mode", "static", "--port", "8000"],
    cwd: rootDir,
    now,
    environment: {
      npm_config_user_agent: "pnpm/10.30.3 npm/? node/v22.0.0",
      npm_lifecycle_event: "build:windows",
    },
    platform: "linux",
    prepareSharp() {
      throw new Error("not used");
    },
    runCommand() {
      write(path.join(rootDir, "dist", "index.html"), "<main>fixture</main>");
    },
    runtimeSourcePath,
    staticEnhancer: enhanceStaticOutput,
    nextEnhancer() {
      throw new Error("not used");
    },
  });

  assert.equal(
    result.archivePath,
    path.join(rootDir, "scope-app-v202608121530.zip"),
  );
  const entries = unzipSync(readFileSync(result.archivePath));
  assert.ok(entries["scope-app-v202608121530/"]);
  assert.equal(
    Buffer.from(entries["scope-app-v202608121530/index.html"]).toString(
      "utf8",
    ),
    "<main>fixture</main>",
  );
  assert.ok(entries["scope-app-v202608121530/start.cmd"]);
  assert.ok(
    entries["scope-app-v202608121530/.web-windows-runtime/static-server.cjs"],
  );
});
