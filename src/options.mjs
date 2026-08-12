const DEFAULT_OPTIONS = Object.freeze({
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

const VALUE_OPTIONS = new Map([
  ["--mode", "mode"],
  ["--port", "port"],
  ["--host", "host"],
  ["--build-script", "buildScript"],
  ["--static-dir", "staticDir"],
  ["--env-file", "envFile"],
]);

function readOption(args, index) {
  const argument = args[index];
  const separatorIndex = argument.indexOf("=");
  if (separatorIndex >= 0) {
    return {
      name: argument.slice(0, separatorIndex),
      nextIndex: index,
      value: argument.slice(separatorIndex + 1),
    };
  }

  return {
    name: argument,
    nextIndex: index + 1,
    value: args[index + 1],
  };
}

function requireValue(name, value) {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${name} requires a non-empty value`);
  }
  return value;
}

export function parseArgs(args) {
  const options = { ...DEFAULT_OPTIONS };

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--help") {
      options.help = true;
      continue;
    }
    if (argument === "--version") {
      options.version = true;
      continue;
    }
    if (argument === "--no-spa") {
      options.spa = false;
      continue;
    }
    if (argument === "--package-only") {
      options.packageOnly = true;
      continue;
    }

    const { name, nextIndex, value } = readOption(args, index);
    const property = VALUE_OPTIONS.get(name);
    if (!property) {
      throw new Error(`Unknown option: ${name}`);
    }

    options[property] = requireValue(name, value);
    index = nextIndex;
  }

  if (!new Set(["auto", "static", "next"]).has(options.mode)) {
    throw new Error(`Invalid mode: ${options.mode}`);
  }

  const parsedPort = Number(options.port);
  if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
    throw new Error("--port must be an integer between 1 and 65535");
  }
  options.port = parsedPort;

  for (const property of ["host", "buildScript", "staticDir"]) {
    if (options[property].trim().length === 0) {
      throw new Error(`--${property} requires a non-empty value`);
    }
  }
  if (!/^[A-Za-z0-9.:-]+$/.test(options.host)) {
    throw new Error("--host must be a valid hostname or IP address");
  }
  if (!/^[A-Za-z0-9:_-]+$/.test(options.buildScript)) {
    throw new Error("--build-script must be a valid npm script name");
  }

  return options;
}

export function validateOptionsForMode(options, mode) {
  if (mode === "static" && options.envFile !== undefined) {
    throw new Error("--env-file is only supported in next mode");
  }
  if (mode === "next" && !options.spa) {
    throw new Error("--no-spa is only supported in static mode");
  }
}
