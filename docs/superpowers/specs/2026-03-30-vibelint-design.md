# vibelint — Design Specification

A CLI linter and analyzer for AI-assisted coding sessions. It analyzes how developers interact with AI coding agents (starting with Claude Code), audits their configuration, and helps them get tasks done in minimal messages with the right model at the right cost.

Code review asks "is the code good?" — vibelint asks "was the *process* of getting to the code good?"

## Tech Stack

- **TypeScript** (strict mode, ESM modules)
- **Node.js CLI** distributed via npm (`npx vibelint`)
- `commander` for CLI framework
- `chalk` for colored terminal output
- `ora` for spinners (single-line), custom ANSI for multi-line progress
- `zod` for schema validation of all external data
- Zero setup: no login, no config file, no account. Auto-detects everything.

## Architecture

### Pipeline

```
Detect → Parse → Analyze → Score → Report
```

Each stage produces well-typed output consumed by the next.

```
┌──────────┐    ┌──────────┐    ┌─────────────────────────┐    ┌─────────┐    ┌──────────┐
│ Detector │───▶│  Parser  │───▶│       Analyzers          │───▶│ Scoring │───▶│ Reporter │
│          │    │          │    │                           │    │         │    │          │
│ Find CC  │    │ JSONL →  │    │ Static (sequential):     │    │ Deduct  │    │ Terminal │
│ sessions │    │ Normal-  │    │  ├─ config-audit         │    │ from    │    │ or JSON  │
│ on disk  │    │ ized     │    │  ├─ repo-scan            │    │ 100     │    │          │
│          │    │ Schema   │    │  └─ permissions          │    │         │    │          │
│          │    │          │    │                           │    │         │    │          │
│          │    │          │    │ LLM (parallel):           │    │         │    │          │
│          │    │          │    │  ├─ efficiency    ◐ → ✓   │    │         │    │          │
│          │    │          │    │  ├─ patterns      ◐ → ✓   │    │         │    │          │
│          │    │          │    │  ├─ output-quality◐ → ✓   │    │         │    │          │
│          │    │          │    │  └─ mismatch      ◐ → ✓   │    │         │    │          │
│          │    │          │    │                           │    │         │    │          │
│          │    │          │    │ Cross-session (after LLM): │    │         │    │          │
│          │    │          │    │  └─ trends                │    │         │    │          │
└──────────┘    └──────────┘    └─────────────────────────┘    └─────────┘    └──────────┘
```

### Key Architectural Decisions

1. **Static checks run first** — free, instant, results shown immediately.
2. **LLM checks run in parallel** — concurrent `claude --print` subprocesses. Terminal shows multi-line spinner with per-check status.
3. **Cross-session analysis runs after per-session LLM analysis** — it needs those results.
4. **Scoring is deterministic** — AI determines *what happened*, the score impact is always a fixed deduction from a table. No AI judgment on severity.
5. **LLM integration via `claude --print`** — uses Claude Code's existing auth. Zero config.

## Project Structure

```
vibelint/
├── package.json
├── tsconfig.json
├── CLAUDE.md
├── src/
│   ├── index.ts                 # CLI entry point (bin)
│   ├── cli.ts                   # Commander setup, commands, flags
│   ├── orchestrator.ts          # Pipeline: detect → parse → analyze → score → report
│   ├── detectors/
│   │   └── claude-code.ts       # Find CC installation, auth, session files on disk
│   ├── parsers/
│   │   └── claude-code.ts       # JSONL → NormalizedSession (Zod-validated)
│   ├── analyzers/
│   │   ├── static/
│   │   │   ├── config-audit.ts  # CLAUDE.md checks
│   │   │   ├── repo-scan.ts     # Repo structure vs config gaps
│   │   │   └── permissions.ts   # .claude/settings.json analysis
│   │   ├── conversation/
│   │   │   ├── efficiency.ts    # Correction spirals, test loops, token bonfires
│   │   │   ├── patterns.ts      # Scope creep, yak-shaving, context starvation
│   │   │   └── output-quality.ts # Ignored errors, repeated mistakes
│   │   ├── model-usage/
│   │   │   └── mismatch.ts      # Over/underpowered model, effort mismatch
│   │   └── cross-session/
│   │       └── trends.ts        # Recurring corrections, duplicate work, efficiency trends
│   ├── scoring/
│   │   └── index.ts             # Deterministic scoring: 100 - deductions, ranks
│   ├── reporters/
│   │   ├── terminal.ts          # Chalk output, score bars, rank display
│   │   ├── json.ts              # Machine-readable JSON
│   │   └── progress.ts          # Multi-line spinner for parallel LLM checks
│   ├── llm/
│   │   └── client.ts            # claude --print wrapper, Zod response validation
│   ├── schemas/
│   │   └── index.ts             # All Zod schemas
│   └── utils/
│       ├── fs.ts                # File system helpers
│       ├── git.ts               # Git helpers
│       └── tokens.ts            # Token counting + pricing
├── tests/
│   ├── fixtures/                # Sample JSONL transcripts, CLAUDE.md files
│   ├── parsers/
│   ├── analyzers/
│   ├── scoring/
│   └── reporters/
```

## CLI

Single command, no subcommands.

```
vibelint [options]
```

### Flags

| Flag | Effect |
|------|--------|
| `--static` | Only static checks, zero tokens, instant |
| `--session <id>` | Analyze a specific session by UUID or index (#14) |
| `--last <n>` | Analyze last N sessions (default: all from last 7 days) |
| `--json` | JSON output, no colors (for CI/piping) |
| `--verbose` | Show evidence excerpts under each finding |
| `--cost` | Show only the model usage / cost analysis section |
| `--no-confirm` | Skip the token usage confirmation prompt |
| `-h, --help` | Show help |
| `-v, --version` | Show version |

### Execution Flow by Flag

| Flags | What runs |
|-------|-----------|
| (none) | Static → confirm → LLM → cross-session → scores → full report |
| `--static` | Static → config/repo report only |
| `--cost` | Parse sessions → model usage report only (no LLM) |
| `--json` | Same pipeline, JSON output |
| `--session #14` | Full pipeline scoped to one session, no cross-session |
| `--no-confirm` | Skip "this will cost ~X tokens, continue?" prompt |

## Claude Code Data Parsing

### Session Discovery

- `~/.claude/projects/{encoded-path}/` contains JSONL files, one per session (named by UUID)
- `~/.claude/sessions/` contains active session metadata (PID, sessionId, cwd, startedAt)
- `~/.claude/stats-cache.json` has aggregate stats (tokens by model, daily activity)

### JSONL Event Types

| Type | What we extract |
|------|----------------|
| `user` | Message content, timestamp, cwd, gitBranch, permissionMode, slug |
| `assistant` | Message content, model, token usage, tool calls, stop_reason |
| `progress` | Hook events — detect permission prompts |
| `file-history-snapshot` | Which files were modified |

### Token Data

Token data is real, not estimated. Assistant messages include:

```typescript
usage: {
  input_tokens: number,
  output_tokens: number,
  cache_creation_input_tokens: number,
  cache_read_input_tokens: number,
}
```

### Model Data

`message.model` gives the exact model string: `"claude-opus-4-6"`, `"claude-sonnet-4-6"`, etc.

### Defensive Parsing

Every JSONL line is validated through Zod. Lines that don't match get skipped with a warning. The `version` field is checked to warn if the Claude Code format may have changed.

## Schemas

### NormalizedSession

```typescript
{
  id: string;
  tool: 'claude-code';
  repoPath: string;
  startedAt: Date;
  endedAt?: Date;
  initialPrompt: string;
  slug: string;
  messages: NormalizedMessage[];
  totalInputTokens: number;
  totalOutputTokens: number;
  filesChanged: string[];
  modelUsage: ModelUsage[];
}
```

### NormalizedMessage

```typescript
{
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  model?: string;
  tokensIn?: number;
  tokensOut?: number;
  toolCalls?: { name: string; input: unknown; result?: string }[];
}
```

### ModelUsage

```typescript
{
  model: string;        // e.g. 'claude-opus-4-6'
  messageCount: number;
  totalInputTokens: number;
  totalOutputTokens: number;
}
```

### CheckResult

```typescript
{
  id: string;
  category: 'config' | 'conversation' | 'model-usage' | 'cross-session' | 'repo';
  severity: 'error' | 'warning' | 'info';
  title: string;
  description: string;
  suggestion?: string;
  evidence?: string[];
  deduction: number;
  autoFixable: boolean;
}
```

### SessionScore

```typescript
{
  sessionId: string;
  slug: string;
  baseScore: 100;
  deductions: { checkId: string; points: number; reason: string }[];
  finalScore: number;
  rank: 'S' | 'A' | 'B' | 'C' | 'D' | 'F';
  rankLabel: string;
}
```

### RepoHealth

```typescript
{
  configScore: number;
  avgSessionScore: number;
  overallScore: number;
  rank: 'S' | 'A' | 'B' | 'C' | 'D' | 'F';
  rankLabel: string;
  topActions: { action: string; pointsBack: number }[];
}
```

### LLMCheckResponse

```typescript
{
  found: boolean;
  occurrences: { description: string; evidence: string }[];
}
```

All schemas are Zod-first, TypeScript types inferred via `z.infer`. External data (JSONL lines, LLM responses) is runtime-validated. Internal data (CheckResult between stages) is typed but not runtime-validated.

## Checks

### Static / Config (zero tokens)

| ID | Severity | Deduction | What it detects |
|----|----------|-----------|----------------|
| `empty-claude-md` | error | -15 | No CLAUDE.md or content < 50 chars |
| `stale-claude-md` | error | -10 | CLAUDE.md references files/paths that don't exist |
| `bloated-config` | warning | -5 | CLAUDE.md exceeds ~3000 tokens |
| `missing-tool-conventions` | error | -10 | Repo has linter/formatter configs but CLAUDE.md doesn't mention them |
| `permissions-too-broad` | warning | -5 | Bash(*) and Write(*) with no restrictions |
| `permissions-too-narrow` | info | 0 | Very restrictive + high permission prompt count in sessions |
| `missing-project-context` | error | -10 | Monorepo/complex structure with no guidance in CLAUDE.md |
| `undocumented-architecture` | warning | -5 | Detectable patterns (MVC, etc.) not described in CLAUDE.md |
| `test-strategy-gap` | warning | -5 | Tests exist but CLAUDE.md doesn't describe testing approach |
| `missing-dependency-context` | warning | -3 | Non-standard dependencies with no explanation |
| `no-custom-commands` | warning | -3 | Repetitive prompts across sessions but no .claude/commands/ |

#### Static Analyzer Details

**config-audit.ts:**
- `empty-claude-md`: Check for CLAUDE.md at repo root, verify content length > 50 chars
- `stale-claude-md`: Extract file paths from CLAUDE.md, verify each exists via `git ls-files` or fs
- `bloated-config`: Estimate tokens (chars / 4), warn if > 3000
- `missing-tool-conventions`: Scan root for `.eslintrc*`, `.prettierrc*`, `biome.json`, etc. Flag if CLAUDE.md doesn't mention the tool
- `test-strategy-gap`: Detect test directories/files, flag if CLAUDE.md doesn't mention testing
- `missing-dependency-context`: Parse `package.json`, flag non-top-1000 npm packages not mentioned in CLAUDE.md

**permissions.ts:**
- `permissions-too-broad`: Parse `.claude/settings.json`, flag `Bash(*)` or `Write(*)` with no restrictions
- `permissions-too-narrow`: Very restrictive permissions + high ratio of permission `progress` events in sessions

**repo-scan.ts:**
- `missing-project-context`: Detect monorepo patterns (multiple `package.json`, workspace configs)
- `undocumented-architecture`: Detect `src/controllers/` + `src/models/` = MVC, `src/components/` = component-based, etc.
- `no-custom-commands`: Check `.claude/commands/` exists. If not, check for similar initial prompts across sessions.

### Conversation Analysis (LLM-powered, parallel)

| ID | Severity | Deduction | What it detects |
|----|----------|-----------|----------------|
| `correction-spiral` | error | -10 | 3+ consecutive corrections on same issue |
| `context-starvation` | error | -8 | Agent asked/assumed something config should answer |
| `token-bonfire` | warning | -5 | Disproportionate token spend vs. diff size |
| `scope-creep` | warning | -5 | Diff includes significant work outside original task |
| `yak-shaving` | warning | -5 | Agent went down unrelated rabbit holes |
| `premature-implementation` | info | -3 | Jumped to code without clarifying ambiguity |
| `ignored-errors` | error | -10 | Patched around errors instead of fixing root cause |
| `repeated-mistakes` | error | -8 | Same error type multiple times in one session |
| `test-failure-loops` | error | -10 | 3+ cycles of write → fail → fix → fail |
| `redundant-file-reads` | info | -2 | Same file read multiple times unnecessarily |
| `abandoned-session` | warning | -15 | Session ended without completing the apparent task |
| `contradictory-rules` | error | -8 | Conflicting instructions detected in CLAUDE.md |

#### LLM Analyzer Details

**efficiency.ts:**
- `correction-spiral`: Send message sequence, identify 3+ corrections on same issue
- `test-failure-loops`: Identify write → fail → fix → fail cycles, return count and root cause
- `token-bonfire`: Send token count + diff summary, judge if ratio is disproportionate
- `abandoned-session`: Send initial prompt + final messages, determine if task completed
- `redundant-file-reads`: Send tool call list, identify files read multiple times without changes between

**patterns.ts:**
- `scope-creep`: Send initial prompt + files changed with diff summaries, identify work outside original ask
- `yak-shaving`: Send message flow summary, flag tangential rabbit holes
- `premature-implementation`: Send first few exchanges, check if agent clarified before coding
- `context-starvation`: Send wrong-assumption moments cross-referenced with CLAUDE.md content

**output-quality.ts:**
- `ignored-errors`: Send error messages + subsequent changes, identify patch-arounds vs root cause fixes
- `repeated-mistakes`: Send error sequence, identify same error type recurring
- `contradictory-rules`: Send CLAUDE.md content, identify instructions that conflict with each other (e.g., "always use semicolons" vs "follow standard style" when standard = no semicolons)

#### LLM Prompt Strategy

Each `claude --print` call receives:
1. System instruction defining the check and expected JSON output
2. Only the relevant transcript slice (not the whole session)
3. Strict JSON schema for response, parsed with Zod on return

Each check targets < 5k input tokens by trimming transcript data.

### Model-Task Mismatch (mostly deterministic)

| ID | Severity | Deduction | What it detects |
|----|----------|-----------|----------------|
| `overpowered-model` | warning | -5/session | Opus for < 5 messages with small diff |
| `underpowered-model` | error | -8/session | Haiku for complex task with many corrections |
| `wrong-model-for-phase` | info | -3 | Could have downshifted mid-session |
| `effort-level-mismatch` | warning | -3 | Effort level doesn't match task needs |

`overpowered-model` and `underpowered-model` are deterministic (message count + diff size heuristics). `wrong-model-for-phase` and `effort-level-mismatch` use a light LLM call to evaluate task complexity.

### Cross-Session

| ID | Severity | Deduction | What it detects |
|----|----------|-----------|----------------|
| `recurring-correction` | error | -10 | Same correction in 3+ separate sessions |
| `duplicate-work` | warning | -8 | Same task attempted in multiple sessions |
| `config-drift` | warning | -5 | CLAUDE.md stale vs behavior, or changed but corrections persist |
| `degrading-efficiency` | warning | -5 | Scores/costs trending worse by > 20% |
| `improving-efficiency` | info | 0 | Positive trend (no deduction, positive reinforcement) |

**duplicate-work:** Compare initial prompts and file change patterns. Pre-filter: only send to LLM if two sessions touched > 50% of the same files. LLM does fuzzy intent matching.

**recurring-correction:** Compare correction-spiral findings across sessions. LLM fuzzy-matches correction topics.

**config-drift / degrading-efficiency / improving-efficiency:** Pure math on session scores and timestamps.

## Scoring System

### Session Score

Starts at 100. Each finding deducts its fixed amount. Floor at 0.

```
finalScore = max(0, 100 - sum(deductions))
```

### Ranks

| Score | Bar | Rank | Label | Color |
|-------|-----|------|-------|-------|
| 95-100 | `██████████` | S | "ONESHOT" | Gold |
| 85-94 | `████████░░` | A | "Clean" | Green |
| 70-84 | `██████░░░░` | B | "Solid" | Blue |
| 50-69 | `████░░░░░░` | C | "Messy" | Yellow |
| 25-49 | `██░░░░░░░░` | D | "Expensive" | Orange |
| 0-24 | `█░░░░░░░░░` | F | "Bonfire" | Red |

### Repo Health Score

```
configScore  = 100 - sum(config check deductions)
avgSessionScore = weighted average of analyzed session scores
overallScore = (configScore + avgSessionScore) / 2
```

Same rank table applies.

### Top Actions

After scoring, compute the highest-impact actions:
- Sort unfixed deductions by point value descending
- Show top 3 with the points the user would gain by fixing them
- Phrased as actionable instructions

## LLM Client

### `claude --print` Wrapper

- Spawns `claude --print "prompt"` as a child process via `child_process.execFile`
- Captures stdout, parses as JSON, validates with Zod
- Returns typed result or structured error
- 60 second timeout per call
- On failure (timeout, parse error, non-zero exit): reported as `skipped` with reason, does not crash the run

### Parallel Execution

- Each LLM check spawns its own subprocess
- Orchestrator tracks all promises, updates terminal as each resolves
- Failed checks show as skipped in the report

### Cost Estimation

Before launching LLM checks:
1. Sum character count of all prompts
2. Estimate tokens (chars / 4)
3. Display estimate with dollar amount
4. Prompt for confirmation (unless `--no-confirm`)

Note: `claude --print` uses whatever model the user's Claude Code is configured for. Output includes: "AI analysis powered by your Claude Code configuration."

## Terminal Reporter

### Output Structure

```
$ vibelint

  ◐ Detecting environment...

  Found:
    ✓ Claude Code (authenticated)
    ✓ Git repo: my-app (14 sessions found)

  ▸ CONFIG AUDIT                                        4 checks passed, 2 issues
    ✗ empty-claude-md              No CLAUDE.md found at repo root (-15)
    ✗ missing-tool-conventions     Uses eslint + prettier, not in CLAUDE.md (-10)
    ✓ permissions                  Reasonable scope
    ✓ mcp-servers                  2 configured

  Using Claude Code for AI-powered analysis.
  Estimated cost: ~15k tokens (~$0.06)
  Continue? [Y/n]

  ▸ AI ANALYSIS — Session #14 "add rate limiting"
    ✓ Efficiency
    ✓ Patterns
    ✓ Output quality
    ✓ Model mismatch

  ▸ SESSION #14 — "add rate limiting to the API endpoints"
    Messages: 23  |  Tokens: 38,412  |  Files: 4  |  Model: opus
    ✗ correction-spiral       3 corrections about middleware ordering (-10)
    ✗ test-failure-loops      4 cycles — agent didn't know test DB setup (-10)
    ⚠ scope-creep             Also refactored error handling (-5)
    ⚠ overpowered-model       Opus for moderate task — sonnet recommended (-5)

    ████████░░░░░░░░░░░░  70/100  rank B "Solid"

    You lost 30 points. Add middleware ordering docs to CLAUDE.md
    and switch to sonnet — that's 20 points back.

  ▸ MODEL USAGE (last 7 days, 14 sessions)
    Actual spend (est):     $4.82
    Optimal model choices:  $1.45
    Potential savings:      $3.37 (70%)

  ▸ CROSS-SESSION PATTERNS
    ✗ recurring-correction    "Use zod for validation" corrected in 4 sessions (-10)
    ✗ duplicate-work          "Add rate limiting" attempted in #11 and #14 (-8)
    ⚠ degrading-efficiency    Avg cost per session up 40% vs previous week
    ✓ improving-efficiency    Bug fix sessions down from 12 to 6 messages avg

  ▸ REPO HEALTH

    ██████░░░░░░░░░░░░░░  62/100  rank C "Messy"

    Top 3 actions to improve:
    1. Create a CLAUDE.md with project context (+15)
    2. Add tool conventions for eslint/prettier (+10)
    3. Stop using opus for simple tasks (+5/session)
```

### Presentation Details

- Score bars use block characters (`█` and `░`), 20 chars wide
- Colors by rank: S=gold, A=green, B=blue, C=yellow, D=orange, F=red
- Each finding shows its point deduction inline
- "Top N actions" always actionable, always shows points recoverable
- Multi-line LLM progress: each check on its own line, spinner → checkmark
- `--json` outputs equivalent data as structured JSON, no formatting
- `--verbose` adds evidence excerpts (transcript quotes) under each finding

## Design Principles

1. **Zero friction**: `npx vibelint` in any repo with Claude Code just works.
2. **Static first**: Free, instant checks run first. LLM tokens only with consent.
3. **Actionable output**: Every finding has a suggestion and point value.
4. **Deterministic scoring**: AI finds issues, math computes scores. Same findings = same score.
5. **Gamified**: Ranks and scores designed to motivate improvement. Users should want to hit S rank.
6. **Defensive parsing**: Claude Code formats aren't a public API. Zod-validate everything, skip bad lines.
7. **Extensible**: Detector/parser/analyzer pipeline makes adding Codex/Cursor/other tools a matter of adding a new detector + parser. Everything flows through NormalizedSession.
8. **Privacy**: Session data stays local. Only transcript excerpts sent to API for LLM checks. Be explicit about this.

## Future Work (not V1)

- `vibelint fix` — auto-fix certain issues (generate CLAUDE.md, add tool conventions)
- Codex / Cursor / Windsurf detector + parser plugins
- CI integration mode (exit code based on score threshold)
- Historical score tracking (local SQLite)
- Team/org dashboards
- Custom check plugins
