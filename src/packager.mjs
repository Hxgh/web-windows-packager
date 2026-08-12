import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

import { createDeliveryArchive } from "./archive.mjs";
import { enhanceNextOutput } from "./next-enhancer.mjs";
import { parseArgs, validateOptionsForMode } from "./options.mjs";
import { resolveBuildCommand } from "./package-manager.mjs";
import { prepareWindowsSharp } from "./sharp-download.mjs";
import { enhanceStaticOutput } from "./static-enhancer.mjs";

export function executeCommand(
  command,
  args,
  cwd,
  platform = process.platform,
  spawnCommand = spawnSync,
) {
  const result = spawnCommand(command, args, {
    cwd,
    env: process.env,
    shell: platform === "win32",
    stdio: "inherit",
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed with ${result.status}`);
  }
}

export function detectMode(rootDir, staticDir, requestedMode) {
  const staticOutputDir = path.resolve(rootDir, staticDir);
  const nextOutputDir = path.join(rootDir, ".next", "standalone");
  const staticMatch = existsSync(path.join(staticOutputDir, "index.html"));
  const nextMatch = existsSync(path.join(nextOutputDir, "server.js"));

  if (requestedMode === "static") {
    if (!staticMatch) {
      throw new Error(`Static output has no index.html: ${staticOutputDir}`);
    }
    return "static";
  }
  if (requestedMode === "next") {
    if (!nextMatch) {
      throw new Error(`Missing Next.js standalone server.js: ${nextOutputDir}`);
    }
    return "next";
  }
  if (staticMatch && nextMatch) {
    throw new Error(
      "Build output matches both static and next modes; pass --mode explicitly",
    );
  }
  if (!staticMatch && !nextMatch) {
    throw new Error(
      "Could not detect a static or Next.js standalone build output",
    );
  }
  return nextMatch ? "next" : "static";
}

export function runPackager({
  archive = createDeliveryArchive,
  args,
  cwd,
  environment = process.env,
  nextEnhancer = enhanceNextOutput,
  now,
  platform = process.platform,
  prepareSharp = prepareWindowsSharp,
  runCommand = executeCommand,
  runtimeSourcePath,
  staticEnhancer = enhanceStaticOutput,
}) {
  const options = parseArgs(args);
  if (options.mode !== "auto") {
    validateOptionsForMode(options, options.mode);
  }

  const build = resolveBuildCommand(
    environment,
    platform,
    options.buildScript,
  );
  runCommand(build.command, build.args, cwd, platform);

  const mode = detectMode(cwd, options.staticDir, options.mode);
  validateOptionsForMode(options, mode);

  const outputDir =
    mode === "static"
      ? path.resolve(cwd, options.staticDir)
      : path.join(cwd, ".next", "standalone");

  if (options.packageOnly) {
    const archiveResult = archive({ now, rootDir: cwd, sourceDir: outputDir });
    return {
      archivePath: archiveResult.archivePath,
      mode,
      outputDir,
      packageOnly: true,
    };
  }

  if (mode === "static") {
    staticEnhancer({
      host: options.host,
      outputDir,
      port: options.port,
      rootDir: cwd,
      runtimeSourcePath,
      spa: options.spa,
    });
    const archiveResult = archive({ now, rootDir: cwd, sourceDir: outputDir });
    return { archivePath: archiveResult.archivePath, mode, outputDir };
  }

  const prepared = [];
  try {
    nextEnhancer({
      envFilePath: options.envFile
        ? path.resolve(cwd, options.envFile)
        : undefined,
      host: options.host,
      port: options.port,
      rootDir: cwd,
      standaloneDir: outputDir,
      windowsSharpProvider({ version }) {
        const resource = prepareSharp({ cwd, version });
        prepared.push(resource);
        return resource.packageDir;
      },
    });
  } finally {
    for (const resource of prepared) {
      resource.cleanup();
    }
  }
  const archiveResult = archive({ now, rootDir: cwd, sourceDir: outputDir });
  return { archivePath: archiveResult.archivePath, mode, outputDir };
}
