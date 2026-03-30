# vibelint

CLI linter and analyzer for AI-assisted coding sessions. Parses Claude Code transcripts, runs static + LLM-powered checks, produces gamified efficiency scores.

## Architecture

Pipeline: Detect → Parse → Analyze → Score → Report

- `src/schemas/` — Zod schemas, all types inferred via `z.infer`
- `src/detectors/` — Find AI tool installations and session data on disk
- `src/parsers/` — Parse tool-specific formats into NormalizedSession
- `src/analyzers/` — Static (zero-token) and LLM-powered checks
- `src/scoring/` — Deterministic scoring: 100 minus fixed deductions
- `src/reporters/` — Terminal (chalk) and JSON output
- `src/llm/` — `claude -p` wrapper for LLM-powered checks
- `src/utils/` — File system, git, token estimation helpers

## Commands

- `npm run build` — Compile TypeScript
- `npm test` — Run tests with vitest
- `npm run lint` — Type-check without emitting

## Conventions

- Strict TypeScript, no `any`
- ESM modules (`import`/`export`, `.js` extensions in imports)
- Zod for all external data validation (JSONL lines, LLM responses, config files)
- All imports use `.js` extension (required for NodeNext module resolution)
- Run `npm run lint` before committing
