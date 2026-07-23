import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workflow = readFileSync(
  path.join(ROOT_DIR, ".github", "workflows", "release.yml"),
  "utf8",
);

test("release workflow reconciles GitHub metadata after raw npm publishing", () => {
  assert.doesNotMatch(workflow, /steps\.changesets\.outputs\.version/);
  assert.match(
    workflow,
    /if: \$\{\{ steps\.changesets\.outputs\.hasChangesets == 'false' \}\}/,
  );
  assert.match(workflow, /npm view "\$NAME@\$VERSION" version/);
});
