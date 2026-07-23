# Repository Guidelines

`AGENTS.md` is the only repository instruction source. `CLAUDE.md` must remain a symbolic link to this file.

## Scope

- Keep the package small and framework-output agnostic.
- The tool may add Windows runtime support but must not redefine, trim, rename, or optimize application build output.
- Support npm and pnpm only.
- Do not add project-specific names, addresses, environment keys, deployment paths, or secrets to source, tests, documentation, or generated text.

## Development

- Use Node.js 22 or newer and JavaScript ESM.
- Prefer Node.js built-ins and focused modules.
- Add behavior with test-first red-green-refactor cycles.
- Run `pnpm validate` before publishing or opening a pull request.
- Keep commits focused and do not add AI attribution.
