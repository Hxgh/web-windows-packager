import assert from "node:assert/strict";
import test from "node:test";

import {
  parseArgs,
  validateOptionsForMode,
} from "../src/options.mjs";

test("parseArgs returns the documented defaults", () => {
  assert.deepEqual(parseArgs([]), {
    buildScript: "build",
    envFile: undefined,
    help: false,
    host: "0.0.0.0",
    mode: "auto",
    packageOnly: false,
    port: 3000,
    spa: true,
    staticDir: "dist",
    version: false,
  });
});

test("parseArgs accepts all public options", () => {
  assert.deepEqual(
    parseArgs([
      "--mode",
      "static",
      "--port",
      "8080",
      "--host",
      "127.0.0.1",
      "--build-script",
      "release",
      "--static-dir",
      "build",
      "--env-file",
      "production.env",
      "--no-spa",
      "--package-only",
    ]),
    {
      buildScript: "release",
      envFile: "production.env",
      help: false,
      host: "127.0.0.1",
      mode: "static",
      packageOnly: true,
      port: 8080,
      spa: false,
      staticDir: "build",
      version: false,
    },
  );
});

test("parseArgs rejects unknown options and invalid values", () => {
  assert.throws(() => parseArgs(["--unknown"]), /Unknown option/);
  assert.throws(() => parseArgs(["--mode", "vite"]), /Invalid mode/);
  assert.throws(() => parseArgs(["--port", "0"]), /between 1 and 65535/);
  assert.throws(() => parseArgs(["--port", "12.5"]), /between 1 and 65535/);
  assert.throws(() => parseArgs(["--host", ""]), /non-empty/);
  assert.throws(
    () => parseArgs(["--host", '127.0.0.1" & whoami']),
    /valid hostname or IP address/,
  );
  assert.throws(
    () => parseArgs(["--build-script", "build & whoami"]),
    /build-script.*valid npm script name/i,
  );
});

test("mode validation rejects options that do not apply", () => {
  const defaults = parseArgs([]);

  assert.throws(
    () => validateOptionsForMode({ ...defaults, envFile: ".env" }, "static"),
    /--env-file.*next/i,
  );
  assert.throws(
    () => validateOptionsForMode({ ...defaults, spa: false }, "next"),
    /--no-spa.*static/i,
  );
});
