import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";

const PROJECT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const ENTRY_POINT = path.join(PROJECT_ROOT, "runtime", "static-server-entry.cjs");

async function availablePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => resolve(address.port));
    });
  });
}

async function startServer(t, spa) {
  const rootDir = mkdtempSync(path.join(os.tmpdir(), "wwp-server-"));
  const runtimeDir = path.join(rootDir, ".web-windows-runtime");
  const runtimePath = path.join(runtimeDir, "static-server.cjs");
  const port = await availablePort();
  mkdirSync(path.join(rootDir, "assets"), { recursive: true });
  mkdirSync(runtimeDir, { recursive: true });
  writeFileSync(path.join(rootDir, "index.html"), "<main>spa page</main>");
  writeFileSync(path.join(rootDir, "assets", "app.js"), "console.log('asset')");
  await build({
    bundle: true,
    entryPoints: [ENTRY_POINT],
    format: "cjs",
    platform: "node",
    outfile: runtimePath,
    target: "node22",
  });

  const child = spawn(process.execPath, [runtimePath], {
    cwd: rootDir,
    env: {
      ...process.env,
      HOSTNAME: "127.0.0.1",
      PORT: String(port),
      WEB_WINDOWS_SPA: spa ? "1" : "0",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stderr = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error(`static server did not start: ${stderr}`)),
      5000,
    );
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      if (chunk.includes("Listening on")) {
        clearTimeout(timeout);
        resolve();
      }
    });
    child.once("exit", (code) => {
      clearTimeout(timeout);
      reject(new Error(`static server exited with ${code}: ${stderr}`));
    });
  });

  t.after(async () => {
    if (child.exitCode === null) {
      await new Promise((resolve) => {
        child.once("exit", resolve);
        child.kill();
      });
    }
    rmSync(rootDir, {
      force: true,
      maxRetries: 5,
      recursive: true,
      retryDelay: 100,
    });
  });
  return { port };
}

test("static runtime serves assets and SPA navigation without exposing itself", async (t) => {
  const { port } = await startServer(t, true);
  const origin = `http://127.0.0.1:${port}`;

  const asset = await fetch(`${origin}/assets/app.js`);
  assert.equal(asset.status, 200);
  assert.equal(await asset.text(), "console.log('asset')");

  const navigation = await fetch(`${origin}/nested/route`);
  assert.equal(navigation.status, 200);
  assert.match(await navigation.text(), /spa page/);

  const hidden = await fetch(
    `${origin}/%2eweb-windows-runtime/static-server.cjs`,
  );
  assert.equal(hidden.status, 404);
});

test("static runtime can disable SPA fallback", async (t) => {
  const { port } = await startServer(t, false);
  const response = await fetch(`http://127.0.0.1:${port}/missing-route`);
  assert.equal(response.status, 404);
});
