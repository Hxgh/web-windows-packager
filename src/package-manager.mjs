export function resolveBuildCommand(environment, platform, buildScript) {
  if (environment.npm_lifecycle_event === buildScript) {
    throw new Error(
      `Build script "${buildScript}" would recursively invoke itself`,
    );
  }

  const userAgent = environment.npm_config_user_agent;
  if (!userAgent) {
    throw new Error("Run this command through npm or pnpm");
  }

  const manager = userAgent.split(/[\s/]/, 1)[0];
  if (manager !== "npm" && manager !== "pnpm") {
    throw new Error("Only npm and pnpm are supported");
  }

  const command = platform === "win32" ? `${manager}.cmd` : manager;
  return { args: ["run", buildScript], command };
}
