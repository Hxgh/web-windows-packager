import assert from "node:assert/strict";
import test from "node:test";

import { resolveBuildCommand } from "../src/package-manager.mjs";

test("resolveBuildCommand uses pnpm when invoked by pnpm", () => {
  assert.deepEqual(
    resolveBuildCommand(
      { npm_config_user_agent: "pnpm/10.30.3 npm/? node/v22.0.0" },
      "linux",
      "build",
    ),
    { args: ["run", "build"], command: "pnpm" },
  );
});

test("resolveBuildCommand uses npm when invoked by npm", () => {
  assert.deepEqual(
    resolveBuildCommand(
      { npm_config_user_agent: "npm/11.0.0 node/v22.0.0" },
      "win32",
      "release",
    ),
    { args: ["run", "release"], command: "npm.cmd" },
  );
});

test("resolveBuildCommand rejects unsupported package managers", () => {
  assert.throws(
    () =>
      resolveBuildCommand(
        { npm_config_user_agent: "yarn/4.0.0 npm/? node/v22.0.0" },
        "linux",
        "build",
      ),
    /Only npm and pnpm are supported/,
  );
  assert.throws(
    () => resolveBuildCommand({}, "linux", "build"),
    /Run this command through npm or pnpm/,
  );
});

test("resolveBuildCommand rejects a recursive lifecycle script", () => {
  assert.throws(
    () =>
      resolveBuildCommand(
        {
          npm_config_user_agent: "pnpm/10.30.3 npm/? node/v22.0.0",
          npm_lifecycle_event: "build:windows",
        },
        "linux",
        "build:windows",
      ),
    /would recursively invoke itself/,
  );
});
