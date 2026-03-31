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
  // Frameworks
  'react', 'react-dom', 'next', 'nuxt', 'svelte', 'vue', 'angular',
  'express', 'fastify', 'koa', 'hapi', 'nest', '@nestjs/core',
  // Build tools
  'typescript', 'ts-node', 'tsx', 'esbuild', 'vite', 'webpack', 'rollup', 'turbo',
  // Testing
  'vitest', 'jest', 'mocha', 'chai', 'sinon', 'supertest', 'playwright', 'cypress',
  '@testing-library/react', '@testing-library/jest-dom',
  // Linting
  'eslint', 'prettier', 'biome', 'stylelint',
  // CLI
  'chalk', 'ora', 'commander', 'yargs', 'minimist', 'inquirer',
  // Utilities
  'dotenv', 'cross-env', 'rimraf', 'mkdirp', 'concurrently', 'nodemon',
  'uuid', 'nanoid', 'date-fns', 'dayjs', 'moment',
  'lodash', 'lodash-es', 'underscore', 'ramda',
  // HTTP
  'axios', 'node-fetch', 'undici', 'got', 'ky',
  // Logging
  'winston', 'pino', 'debug', 'morgan',
  // Realtime
  'socket.io', 'ws',
  // ORM / DB
  'mongoose', 'sequelize', 'prisma', 'typeorm', 'knex', 'drizzle-orm',
  'pg', 'mysql2', 'sqlite3', 'redis', 'ioredis',
  // Validation
  'zod', 'io-ts', 'yup', 'joi', 'ajv',
  // Auth
  'jsonwebtoken', 'bcrypt', 'bcryptjs', 'passport', 'next-auth',
  // UI component libraries — individual packages handled by COMMON_SCOPES below
  // Forms
  'react-hook-form', '@hookform/resolvers',
  // Styling
  'tailwindcss', 'postcss', 'autoprefixer', 'sass', 'tailwindcss-animate',
  '@tailwindcss/typography', '@tailwindcss/forms',
  'class-variance-authority', 'clsx', 'tailwind-merge', 'cmdk',
  // Misc common
  '@types/node', '@types/react', '@types/express',
  'sharp', 'multer', 'lucide-react', 'sonner', 'recharts',
  'embla-carousel-react', 'input-otp', 'vaul', 'react-resizable-panels',
  'react-day-picker',
]);

/**
 * Scoped package prefixes that are common enough to not need documentation.
 * Any package under these scopes is considered "known".
 */
const COMMON_SCOPES = [
  '@radix-ui/',
  '@types/',
  '@testing-library/',
  '@tailwindcss/',
  '@nestjs/',
  '@supabase/',
  '@tanstack/',
  '@hookform/',
  '@aws-sdk/',
  '@vercel/',
  '@prisma/',
  '@auth/',
  '@next/',
  '@emotion/',
  '@mui/',
  '@chakra-ui/',
  '@headlessui/',
  '@heroicons/',
  '@tiptap/',
  '@sentry/',
  '@trpc/',
  '@upstash/',
  '@clerk/',
];

/** Common source extensions to try when a path has no extension */
const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.yaml', '.yml'];

/**
 * Known source directory prefixes that indicate a real file path.
 */
const SOURCE_DIR_PREFIXES = [
  'src/', 'lib/', 'app/', 'apps/', 'config/', 'configs/',
  'tests/', 'test/', '__tests__/', 'spec/', 'specs/',
  'packages/', 'components/', 'pages/', 'public/', 'assets/',
  'scripts/', 'tools/', 'utils/', 'helpers/', 'hooks/',
  'middleware/', 'routes/', 'services/', 'models/',
  'controllers/', 'views/', 'types/', 'interfaces/', 'schemas/',
  'dist/', 'build/', 'out/', '.github/', '.claude/',
];

/**
 * Common code patterns with slashes that are NOT file paths.
 */
const CODE_SLASH_PATTERNS = new Set([
  'try/catch', 'true/false', 'yes/no', 'on/off', 'and/or',
  'input/output', 'read/write', 'get/set', 'push/pull',
  'client/server', 'start/stop', 'open/close', 'show/hide',
  'before/after', 'left/right', 'up/down', 'min/max',
  'create/update', 'add/remove', 'enable/disable',
  'success/failure', 'request/response', 'encode/decode',
  'serialize/deserialize', 'encrypt/decrypt', 'lock/unlock',
  'subscribe/unsubscribe', 'mount/unmount', 'attach/detach',
]);

/**
 * Extracts file-like paths from CLAUDE.md content.
 * Only matches paths that start with known source directories or have file extensions.
 * Filters out URLs, npm package names, and common code patterns.
 */
function extractFilePaths(content: string): string[] {
  const pathRegex = /\b([\w.-]+(?:\/[\w.-]+)+(?:\.\w+)?)\b/g;
  const matches: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = pathRegex.exec(content)) !== null) {
    const candidate = match[1];
    if (!candidate.includes('/')) continue;

    // Skip URLs and domain-like patterns
    if (/^https?:/.test(candidate)) continue;
    if (/^\w+\.\w+\//.test(candidate)) continue;

    // Skip npm scoped packages
    if (candidate.startsWith('@')) continue;

    // Skip dotfiles and env files — these shouldn't be tracked or documented
    if (/\/\.\w+/.test(candidate) || candidate.endsWith('.env') || candidate.includes('.env.')) continue;

    // Skip common code patterns (try/catch, true/false, etc.)
    if (CODE_SLASH_PATTERNS.has(candidate.toLowerCase())) continue;

    // Skip if preceded by . or @ (URL or package context)
    const idx = match.index;
    if (idx > 0) {
      const charBefore = content[idx - 1];
      if (charBefore === '.' || charBefore === '@') continue;
    }

    // Only accept if: has a file extension OR starts with a known source dir
    const hasExtension = /\.\w{1,10}$/.test(candidate);
    const startsWithSourceDir = SOURCE_DIR_PREFIXES.some(p => candidate.startsWith(p));
    const isRelativePath = candidate.startsWith('./') || candidate.startsWith('../');

    if (!hasExtension && !startsWithSourceDir && !isRelativePath) continue;

    matches.push(candidate);
  }
  return [...new Set(matches)];
}

/**
 * Checks if a referenced path exists in tracked files.
 * Tries exact match, suffix match, common extensions, and directory prefix match.
 */
function pathExistsInRepo(refPath: string, trackedFiles: string[], trackedSet: Set<string>): boolean {
  // Exact match
  if (trackedSet.has(refPath)) return true;

  // Suffix match (e.g., "lib/foo" matches "src/lib/foo")
  for (const tf of trackedFiles) {
    if (tf.endsWith('/' + refPath) || tf === refPath) return true;
  }

  // Try adding common extensions (e.g., "lib/utils/auth" → "lib/utils/auth.ts")
  if (!refPath.includes('.') || refPath.endsWith('/')) {
    for (const ext of SOURCE_EXTENSIONS) {
      if (trackedSet.has(refPath + ext)) return true;
      for (const tf of trackedFiles) {
        if (tf.endsWith('/' + refPath + ext) || tf === refPath + ext) return true;
      }
    }
    // Also check as index file (e.g., "lib/supabase" → "lib/supabase/index.ts")
    for (const ext of SOURCE_EXTENSIONS) {
      const indexPath = refPath + '/index' + ext;
      if (trackedSet.has(indexPath)) return true;
      for (const tf of trackedFiles) {
        if (tf.endsWith('/' + indexPath) || tf === indexPath) return true;
      }
    }
  }

  // Directory prefix match (e.g., "lib/supabase" matches "lib/supabase/client.ts")
  const dirPrefix = refPath.endsWith('/') ? refPath : refPath + '/';
  for (const tf of trackedFiles) {
    if (tf.startsWith(dirPrefix) || tf.includes('/' + dirPrefix)) return true;
  }

  return false;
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
  const missingPaths = referencedPaths.filter((p) => !pathExistsInRepo(p, trackedFiles, trackedSet));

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
      if (COMMON_PACKAGES.has(pkgName)) continue;
      if (COMMON_SCOPES.some(scope => pkgName.startsWith(scope))) continue;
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
