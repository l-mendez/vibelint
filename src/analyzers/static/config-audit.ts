import { estimateTokens } from '../../utils/tokens.js';
import type { CheckResult } from '../../schemas/index.js';

export interface ConfigAuditInput {
  repoPath: string;
  claudeMdContent: string | null;
  trackedFiles: string[];
  packageJson: Record<string, unknown> | null;
}

/**
 * Linter config file patterns that imply a tool is in use.
 */
const LINTER_PATTERNS: Array<{ pattern: RegExp; toolName: string }> = [
  { pattern: /\.eslintrc(\.(js|cjs|mjs|json|yaml|yml))?$/, toolName: 'eslint' },
  { pattern: /\.prettierrc(\.(js|cjs|mjs|json|yaml|yml))?$/, toolName: 'prettier' },
  { pattern: /biome\.json$/, toolName: 'biome' },
  { pattern: /\.stylelintrc(\.(js|cjs|mjs|json|yaml|yml))?$/, toolName: 'stylelint' },
  { pattern: /stylelint\.config\.(js|cjs|mjs)$/, toolName: 'stylelint' },
];

/**
 * Keywords that indicate the tool is mentioned in the CLAUDE.md.
 * Map from toolName to alternative keywords to search.
 */
const TOOL_KEYWORDS: Record<string, string[]> = {
  eslint: ['eslint'],
  prettier: ['prettier'],
  biome: ['biome'],
  stylelint: ['stylelint'],
};

/**
 * Testing-related keywords that should appear in CLAUDE.md if tests exist.
 */
const TESTING_KEYWORDS = ['test', 'testing', 'jest', 'vitest', 'mocha', 'pytest', 'spec'];

/**
 * Patterns that identify test files.
 */
const TEST_FILE_PATTERNS = [
  /\/test\//,
  /\/tests\//,
  /\/__tests__\//,
  /\.test\./,
  /\.spec\./,
];

/**
 * Common packages that don't need to be mentioned in CLAUDE.md.
 */
const COMMON_PACKAGES = new Set([
  'react', 'react-dom', 'express', 'fastify', 'koa', 'hapi',
  'zod', 'lodash', 'lodash-es', 'axios', 'node-fetch', 'undici',
  'typescript', 'ts-node', 'tsx', 'esbuild', 'vite', 'webpack', 'rollup',
  'vitest', 'jest', 'mocha', 'chai', 'sinon', 'supertest',
  'eslint', 'prettier', 'biome', 'stylelint',
  'chalk', 'ora', 'commander', 'yargs', 'minimist',
  'dotenv', 'cross-env', 'rimraf', 'mkdirp',
  'uuid', 'nanoid', 'date-fns', 'dayjs', 'moment',
  'winston', 'pino', 'debug',
  'socket.io', 'ws',
  'mongoose', 'sequelize', 'prisma', 'typeorm', 'knex',
  'next', 'nuxt', 'svelte', 'vue', 'angular',
  '@types/node', '@types/react', '@types/express',
  'zod', 'io-ts', 'yup', 'joi',
]);

/**
 * Extracts file-like paths from CLAUDE.md content.
 * Looks for paths matching patterns like `src/foo/bar.ts`.
 */
function extractFilePaths(content: string): string[] {
  // Match paths that look like relative file paths: word/word/... with extension
  const pathRegex = /\b([\w.-]+(?:\/[\w.-]+)+(?:\.\w+)?)\b/g;
  const matches: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = pathRegex.exec(content)) !== null) {
    const candidate = match[1];
    // Must contain at least one slash and look like a real file path
    if (candidate.includes('/') && !candidate.startsWith('http')) {
      matches.push(candidate);
    }
  }
  return [...new Set(matches)];
}

/**
 * Runs the config audit checks against CLAUDE.md content and repo configuration.
 */
export async function runConfigAudit(input: ConfigAuditInput): Promise<CheckResult[]> {
  const { claudeMdContent, trackedFiles, packageJson } = input;
  const results: CheckResult[] = [];

  // Check 1: empty-claude-md
  const isEmpty = claudeMdContent === null || claudeMdContent.length < 50;
  if (isEmpty) {
    results.push({
      id: 'empty-claude-md',
      category: 'config',
      severity: 'error',
      title: 'CLAUDE.md is missing or too short',
      description:
        'CLAUDE.md is either missing or contains fewer than 50 characters. It should document project conventions, commands, and architecture.',
      suggestion: 'Create a CLAUDE.md with at least project commands, architecture overview, and coding conventions.',
      evidence: claudeMdContent === null ? ['CLAUDE.md not found'] : [`Content length: ${claudeMdContent.length} chars`],
      deduction: 15,
      autoFixable: false,
    });
    // Return early — remaining checks depend on content
    return results;
  }

  const content = claudeMdContent;

  // Check 2: stale-claude-md
  const referencedPaths = extractFilePaths(content);
  const trackedSet = new Set(trackedFiles);
  const missingPaths = referencedPaths.filter((p) => {
    // Check exact match or suffix match (relative vs absolute)
    if (trackedSet.has(p)) return false;
    // Also check if any tracked file ends with this path
    for (const tf of trackedFiles) {
      if (tf.endsWith('/' + p) || tf === p) return false;
    }
    return true;
  });

  if (missingPaths.length > 0) {
    results.push({
      id: 'stale-claude-md',
      category: 'config',
      severity: 'error',
      title: 'CLAUDE.md references files that no longer exist',
      description: 'CLAUDE.md references file paths that are not present in the tracked files list.',
      suggestion: 'Update CLAUDE.md to remove or correct references to missing files.',
      evidence: missingPaths.map((p) => `Missing: ${p}`),
      deduction: 10,
      autoFixable: false,
    });
  }

  // Check 3: bloated-config
  const tokenCount = estimateTokens(content);
  if (tokenCount > 3000) {
    results.push({
      id: 'bloated-config',
      category: 'config',
      severity: 'warning',
      title: 'CLAUDE.md is too long',
      description: `CLAUDE.md contains ~${tokenCount} tokens, which may consume excessive context window space.`,
      suggestion: 'Trim CLAUDE.md to essential information. Consider moving detailed docs to separate files.',
      evidence: [`Estimated tokens: ${tokenCount}`],
      deduction: 5,
      autoFixable: false,
    });
  }

  // Check 4: missing-tool-conventions
  const contentLower = content.toLowerCase();
  const detectedTools = new Set<string>();

  for (const file of trackedFiles) {
    for (const { pattern, toolName } of LINTER_PATTERNS) {
      if (pattern.test(file)) {
        detectedTools.add(toolName);
      }
    }
  }

  const unmentionedTools: string[] = [];
  for (const toolName of detectedTools) {
    const keywords = TOOL_KEYWORDS[toolName] ?? [toolName];
    const mentioned = keywords.some((kw) => contentLower.includes(kw.toLowerCase()));
    if (!mentioned) {
      unmentionedTools.push(toolName);
    }
  }

  if (unmentionedTools.length > 0) {
    results.push({
      id: 'missing-tool-conventions',
      category: 'config',
      severity: 'error',
      title: 'CLAUDE.md missing tool conventions',
      description: 'Linter/formatter config files exist but CLAUDE.md does not mention how to use them.',
      suggestion: `Add a section to CLAUDE.md explaining the conventions for: ${unmentionedTools.join(', ')}.`,
      evidence: unmentionedTools.map((t) => `Tool config detected but not mentioned: ${t}`),
      deduction: 10,
      autoFixable: false,
    });
  }

  // Check 5: test-strategy-gap
  const hasTestFiles = trackedFiles.some((f) => TEST_FILE_PATTERNS.some((p) => p.test(f)));
  if (hasTestFiles) {
    const mentionsTestingKeyword = TESTING_KEYWORDS.some((kw) => contentLower.includes(kw));
    if (!mentionsTestingKeyword) {
      results.push({
        id: 'test-strategy-gap',
        category: 'config',
        severity: 'warning',
        title: 'CLAUDE.md missing test strategy',
        description: 'The repo contains test files but CLAUDE.md does not describe the testing approach.',
        suggestion: 'Add a testing section to CLAUDE.md describing how to run tests and the testing framework used.',
        evidence: ['Test files detected but no testing keywords found in CLAUDE.md'],
        deduction: 5,
        autoFixable: false,
      });
    }
  }

  // Check 6: missing-dependency-context
  if (packageJson !== null) {
    const deps: Record<string, unknown> = {};
    const rawDeps = packageJson['dependencies'];
    const rawDevDeps = packageJson['devDependencies'];

    if (rawDeps !== null && typeof rawDeps === 'object' && !Array.isArray(rawDeps)) {
      Object.assign(deps, rawDeps as Record<string, unknown>);
    }
    if (rawDevDeps !== null && typeof rawDevDeps === 'object' && !Array.isArray(rawDevDeps)) {
      Object.assign(deps, rawDevDeps as Record<string, unknown>);
    }

    const unmentioned: string[] = [];
    for (const pkgName of Object.keys(deps)) {
      // Strip scope prefix for lookup
      const baseName = pkgName.startsWith('@') ? pkgName : pkgName;
      if (COMMON_PACKAGES.has(baseName)) continue;
      if (!contentLower.includes(pkgName.toLowerCase())) {
        unmentioned.push(pkgName);
      }
    }

    if (unmentioned.length > 0) {
      results.push({
        id: 'missing-dependency-context',
        category: 'config',
        severity: 'warning',
        title: 'CLAUDE.md missing dependency context',
        description: 'Some non-common packages are not mentioned in CLAUDE.md, so AI assistants may not understand their purpose.',
        suggestion: 'Add a brief section to CLAUDE.md explaining key non-standard dependencies.',
        evidence: unmentioned.slice(0, 10).map((p) => `Not mentioned: ${p}`),
        deduction: 3,
        autoFixable: false,
      });
    }
  }

  return results;
}
