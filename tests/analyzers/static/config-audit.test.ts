import { describe, it, expect } from 'vitest';
import { runConfigAudit } from '../../../src/analyzers/static/config-audit.js';
import type { ConfigAuditInput } from '../../../src/analyzers/static/config-audit.js';

const BASE_CONTENT = `# My Project

This is a well-documented project with many details.
We use TypeScript and follow strict conventions.
Commands: npm run build, npm run lint.
`;

describe('runConfigAudit', () => {
  // --- empty-claude-md ---

  it('flags empty-claude-md when claudeMdContent is null', async () => {
    const input: ConfigAuditInput = {
      repoPath: '/repo',
      claudeMdContent: null,
      trackedFiles: [],
      packageJson: null,
    };
    const results = await runConfigAudit(input);
    const ids = results.map((r) => r.id);
    expect(ids).toContain('empty-claude-md');
  });

  it('flags empty-claude-md when content is fewer than 50 chars', async () => {
    const input: ConfigAuditInput = {
      repoPath: '/repo',
      claudeMdContent: 'Short',
      trackedFiles: [],
      packageJson: null,
    };
    const results = await runConfigAudit(input);
    const ids = results.map((r) => r.id);
    expect(ids).toContain('empty-claude-md');
  });

  it('does NOT flag empty-claude-md when content is 100+ chars', async () => {
    const input: ConfigAuditInput = {
      repoPath: '/repo',
      claudeMdContent: BASE_CONTENT,
      trackedFiles: [],
      packageJson: null,
    };
    const results = await runConfigAudit(input);
    const ids = results.map((r) => r.id);
    expect(ids).not.toContain('empty-claude-md');
  });

  it('returns early (only empty-claude-md) when content is null', async () => {
    const input: ConfigAuditInput = {
      repoPath: '/repo',
      claudeMdContent: null,
      trackedFiles: ['src/foo.ts', '.eslintrc.json'],
      packageJson: { dependencies: { 'custom-lib': '1.0.0' } },
    };
    const results = await runConfigAudit(input);
    expect(results).toHaveLength(1);
    expect(results[0].id).toBe('empty-claude-md');
  });

  // --- stale-claude-md ---

  it('flags stale-claude-md when CLAUDE.md references files not in trackedFiles', async () => {
    const input: ConfigAuditInput = {
      repoPath: '/repo',
      claudeMdContent:
        BASE_CONTENT + '\nSee src/legacy/old-module.ts for details about the old system.',
      trackedFiles: ['src/index.ts'],
      packageJson: null,
    };
    const results = await runConfigAudit(input);
    const ids = results.map((r) => r.id);
    expect(ids).toContain('stale-claude-md');
  });

  it('does NOT flag stale-claude-md when referenced files exist in trackedFiles', async () => {
    const input: ConfigAuditInput = {
      repoPath: '/repo',
      claudeMdContent: BASE_CONTENT + '\nSee src/index.ts for the entry point.',
      trackedFiles: ['src/index.ts'],
      packageJson: null,
    };
    const results = await runConfigAudit(input);
    const ids = results.map((r) => r.id);
    expect(ids).not.toContain('stale-claude-md');
  });

  // --- bloated-config ---

  it('flags bloated-config when content is very long (15000+ chars)', async () => {
    // 15000 chars → ~3750 tokens (> 3000)
    const longContent = 'A'.repeat(15000);
    const input: ConfigAuditInput = {
      repoPath: '/repo',
      claudeMdContent: longContent,
      trackedFiles: [],
      packageJson: null,
    };
    const results = await runConfigAudit(input);
    const ids = results.map((r) => r.id);
    expect(ids).toContain('bloated-config');
  });

  it('does NOT flag bloated-config when content is short', async () => {
    const input: ConfigAuditInput = {
      repoPath: '/repo',
      claudeMdContent: BASE_CONTENT,
      trackedFiles: [],
      packageJson: null,
    };
    const results = await runConfigAudit(input);
    const ids = results.map((r) => r.id);
    expect(ids).not.toContain('bloated-config');
  });

  // --- missing-tool-conventions ---

  it('flags missing-tool-conventions when .eslintrc.json exists but CLAUDE.md does not mention eslint', async () => {
    const input: ConfigAuditInput = {
      repoPath: '/repo',
      claudeMdContent: BASE_CONTENT,
      trackedFiles: ['.eslintrc.json', 'src/index.ts'],
      packageJson: null,
    };
    const results = await runConfigAudit(input);
    const ids = results.map((r) => r.id);
    expect(ids).toContain('missing-tool-conventions');
  });

  it('does NOT flag missing-tool-conventions when eslint is mentioned in CLAUDE.md', async () => {
    const input: ConfigAuditInput = {
      repoPath: '/repo',
      claudeMdContent: BASE_CONTENT + '\nRun eslint to check code style.',
      trackedFiles: ['.eslintrc.json', 'src/index.ts'],
      packageJson: null,
    };
    const results = await runConfigAudit(input);
    const ids = results.map((r) => r.id);
    expect(ids).not.toContain('missing-tool-conventions');
  });

  it('flags missing-tool-conventions for biome.json when biome is not mentioned', async () => {
    const input: ConfigAuditInput = {
      repoPath: '/repo',
      claudeMdContent: BASE_CONTENT,
      trackedFiles: ['biome.json', 'src/index.ts'],
      packageJson: null,
    };
    const results = await runConfigAudit(input);
    const ids = results.map((r) => r.id);
    expect(ids).toContain('missing-tool-conventions');
    const check = results.find((r) => r.id === 'missing-tool-conventions');
    expect(check?.evidence?.some((e) => e.includes('biome'))).toBe(true);
  });

  // --- test-strategy-gap ---

  it('flags test-strategy-gap when test files exist but CLAUDE.md has no testing keywords', async () => {
    const input: ConfigAuditInput = {
      repoPath: '/repo',
      claudeMdContent: BASE_CONTENT,
      trackedFiles: ['src/index.ts', 'src/utils.test.ts'],
      packageJson: null,
    };
    const results = await runConfigAudit(input);
    const ids = results.map((r) => r.id);
    expect(ids).toContain('test-strategy-gap');
  });

  it('does NOT flag test-strategy-gap when CLAUDE.md mentions testing', async () => {
    const input: ConfigAuditInput = {
      repoPath: '/repo',
      claudeMdContent: BASE_CONTENT + '\nRun npm test to execute vitest.',
      trackedFiles: ['src/index.ts', 'src/utils.test.ts'],
      packageJson: null,
    };
    const results = await runConfigAudit(input);
    const ids = results.map((r) => r.id);
    expect(ids).not.toContain('test-strategy-gap');
  });

  it('does NOT flag test-strategy-gap when no test files exist', async () => {
    const input: ConfigAuditInput = {
      repoPath: '/repo',
      claudeMdContent: BASE_CONTENT,
      trackedFiles: ['src/index.ts', 'src/utils.ts'],
      packageJson: null,
    };
    const results = await runConfigAudit(input);
    const ids = results.map((r) => r.id);
    expect(ids).not.toContain('test-strategy-gap');
  });

  // --- missing-dependency-context ---

  it('flags missing-dependency-context for non-common packages not in CLAUDE.md', async () => {
    const input: ConfigAuditInput = {
      repoPath: '/repo',
      claudeMdContent: BASE_CONTENT,
      trackedFiles: [],
      packageJson: { dependencies: { 'my-custom-library': '1.0.0' } },
    };
    const results = await runConfigAudit(input);
    const ids = results.map((r) => r.id);
    expect(ids).toContain('missing-dependency-context');
  });

  it('does NOT flag missing-dependency-context for common packages', async () => {
    const input: ConfigAuditInput = {
      repoPath: '/repo',
      claudeMdContent: BASE_CONTENT,
      trackedFiles: [],
      packageJson: { dependencies: { react: '^18.0.0', zod: '^3.0.0' } },
    };
    const results = await runConfigAudit(input);
    const ids = results.map((r) => r.id);
    expect(ids).not.toContain('missing-dependency-context');
  });

  it('returns empty array for well-configured repo', async () => {
    const input: ConfigAuditInput = {
      repoPath: '/repo',
      claudeMdContent:
        BASE_CONTENT +
        '\nRun eslint for linting. We use vitest for testing. Run npm test.',
      trackedFiles: ['.eslintrc.json', 'src/index.ts', 'src/index.test.ts'],
      packageJson: { dependencies: { react: '^18.0.0' } },
    };
    const results = await runConfigAudit(input);
    const ids = results.map((r) => r.id);
    expect(ids).not.toContain('empty-claude-md');
    expect(ids).not.toContain('missing-tool-conventions');
    expect(ids).not.toContain('test-strategy-gap');
    expect(ids).not.toContain('bloated-config');
  });
});
