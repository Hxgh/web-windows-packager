# web-windows-packager

Add Windows runtime support to an existing web build output without redefining, moving, trimming, or optimizing the application's files.

## Requirements

- Build machine: Node.js 22 or newer, using npm or pnpm
- Windows machine: Windows x64 and Node.js 22 x64

Yarn and Bun are not supported. The generated Windows output does not need npm, pnpm, network access, or a globally installed static server.

## Install

```bash
pnpm add --save-dev web-windows-packager
```

## Static output

The project chooses its build tool and output directory. The packager only adds `start.cmd`, `README-Windows.txt`, and `.web-windows-runtime/` to that directory.

```json
{
  "scripts": {
    "build": "vite build",
    "build:windows": "web-windows-packager --mode static --port 8000"
  }
}
```

For a non-default output directory:

```bash
web-windows-packager --mode static --static-dir site-output --port 8000
```

SPA fallback is enabled by default. Pass `--no-spa` to disable it.

## Next.js standalone output

Set `output: "standalone"` in the application's Next.js configuration, then add:

```json
{
  "scripts": {
    "build": "next build",
    "build:windows": "web-windows-packager --mode next --port 8100 --env-file .env.local"
  }
}
```

The enhanced directory remains `.next/standalone/`. The packager adds the launcher, copies missing `public` and `.next/static` directories required by Next.js standalone, materializes pnpm links, and replaces Sharp's host-native package with the matching Windows x64 package when Sharp is present. Other native `.node` modules are rejected.

`--env-file` explicitly copies the selected file to `.next/standalone/.env.local`. Treat that output as sensitive.

## CLI

```text
--mode <auto|static|next>   default: auto
--port <1-65535>            default: 3000
--host <address>            default: 0.0.0.0
--build-script <name>       default: build
--static-dir <path>         default: dist
--env-file <path>           next mode only
--no-spa                    static mode only
--help
--version
```

Generated launchers use the configured host and port as defaults. Set `HOSTNAME` or `PORT` before running `start.cmd` to override them.

If a project already owns one of the reserved generated paths, packaging fails instead of overwriting it. Re-running the packager may update files carrying its generation marker.

## Scope

This package does not bundle Node.js, create ZIP/EXE/MSI files, configure Windows Firewall, install a Windows service, configure startup, sign code, package Electron applications, or repair native modules other than Sharp.

## License

MIT
