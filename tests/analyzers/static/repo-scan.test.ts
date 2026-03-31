import { describe, it, expect } from 'vitest';
import { runRepoScan } from '../../../src/analyzers/static/repo-scan.js';
import type { RepoScanInput } from '../../../src/analyzers/static/repo-scan.js';

const BASIC_CLAUDE_MD = `# My Project

This project provides a simple web API.
Run npm run build to compile. Run npm test to run tests.
`;

describe('runRepoScan', () => {
  // --- missing-project-context ---

  it('flags missing-project-context for monorepo with multiple package.json but no CLAUDE.md guidance', async () => {
    const input: RepoScanInput = {
      claudeMdContent: BASIC_CLAUDE_MD,
      trackedFiles: [
        'package.json',
        'packages/app/package.json',
        'packages/lib/package.json',
        'packages/app/src/index.ts',
      ],
      hasClaudeCommands: false,
      sessionPrompts: [],
    };
    const results = await runRepoScan(input);
    const ids = results.map((r) => r.id);
    expect(ids).toContain('missing-project-context');
  });

  it('flags missing-project-context when packages/ path detected in trackedFiles', async () => {
    const input: RepoScanInput = {
      claudeMdContent: BASIC_CLAUDE_MD,
      trackedFiles: ['package.json', 'packages/core/src/index.ts'],
      hasClaudeCommands: false,
      sessionPrompts: [],
    };
    const results = await runRepoScan(input);
    const ids = results.map((r) => r.id);
    expect(ids).toContain('missing-project-context');
  });

  it('flags missing-project-context when apps/ path detected in trackedFiles', async () => {
    const input: RepoScanInput = {
      claudeMdContent: BASIC_CLAUDE_MD,
      trackedFiles: ['package.json', 'apps/web/src/index.ts'],
      hasClaudeCommands: false,
      sessionPrompts: [],
    };
    const results = await runRepoScan(input);
    const ids = results.map((r) => r.id);
    expect(ids).toContain('missing-project-context');
  });

  it('does NOT flag missing-project-context for single-package repo', async () => {
    const input: RepoScanInput = {
      claudeMdContent: BASIC_CLAUDE_MD,
      trackedFiles: ['package.json', 'src/index.ts', 'src/utils.ts'],
      hasClaudeCommands: false,
      sessionPrompts: [],
    };
    const results = await runRepoScan(input);
    const ids = results.map((r) => r.id);
    expect(ids).not.toContain('missing-project-context');
  });

  it('does NOT flag missing-project-context when CLAUDE.md mentions monorepo', async () => {
    const input: RepoScanInput = {
      claudeMdContent: BASIC_CLAUDE_MD + '\nThis is a monorepo using npm workspaces.',
      trackedFiles: ['package.json', 'packages/app/package.json', 'packages/app/src/index.ts'],
      hasClaudeCommands: false,
      sessionPrompts: [],
    };
    const results = await runRepoScan(input);
    const ids = results.map((r) => r.id);
    expect(ids).not.toContain('missing-project-context');
  });

  // --- undocumented-architecture ---

  it('flags undocumented-architecture for MVC pattern without CLAUDE.md description', async () => {
    const input: RepoScanInput = {
      claudeMdContent: BASIC_CLAUDE_MD,
      trackedFiles: [
        'src/controllers/userController.ts',
        'src/models/userModel.ts',
        'src/index.ts',
      ],
      hasClaudeCommands: false,
      sessionPrompts: [],
    };
    const results = await runRepoScan(input);
    const ids = results.map((r) => r.id);
    expect(ids).toContain('undocumented-architecture');
  });

  it('does NOT flag undocumented-architecture when MVC is described in CLAUDE.md', async () => {
    const input: RepoScanInput = {
      claudeMdContent:
        BASIC_CLAUDE_MD + '\nThe project follows the MVC pattern with controllers, models, and views.',
      trackedFiles: [
        'src/controllers/userController.ts',
        'src/models/userModel.ts',
        'src/index.ts',
      ],
      hasClaudeCommands: false,
      sessionPrompts: [],
    };
    const results = await runRepoScan(input);
    const ids = results.map((r) => r.id);
    expect(ids).not.toContain('undocumented-architecture');
  });

  it('flags undocumented-architecture for component-based pattern', async () => {
    const input: RepoScanInput = {
      claudeMdContent: BASIC_CLAUDE_MD,
      trackedFiles: [
        'src/components/Button.tsx',
        'src/components/Header.tsx',
        'src/index.tsx',
      ],
      hasClaudeCommands: false,
      sessionPrompts: [],
    };
    const results = await runRepoScan(input);
    const ids = results.map((r) => r.id);
    expect(ids).toContain('undocumented-architecture');
  });

  it('does NOT flag undocumented-architecture when components are mentioned in CLAUDE.md', async () => {
    const input: RepoScanInput = {
      claudeMdContent: BASIC_CLAUDE_MD + '\nUI components live in src/components.',
      trackedFiles: [
        'src/components/Button.tsx',
        'src/components/Header.tsx',
        'src/index.tsx',
      ],
      hasClaudeCommands: false,
      sessionPrompts: [],
    };
    const results = await runRepoScan(input);
    const ids = results.map((r) => r.id);
    expect(ids).not.toContain('undocumented-architecture');
  });

  it('flags undocumented-architecture for service+repository pattern', async () => {
    const input: RepoScanInput = {
      claudeMdContent: BASIC_CLAUDE_MD,
      trackedFiles: [
        'src/services/userService.ts',
        'src/repositories/userRepository.ts',
        'src/index.ts',
      ],
      hasClaudeCommands: false,
      sessionPrompts: [],
    };
    const results = await runRepoScan(input);
    const ids = results.map((r) => r.id);
    expect(ids).toContain('undocumented-architecture');
  });

  it('does NOT flag undocumented-architecture when no patterns are detected', async () => {
    const input: RepoScanInput = {
      claudeMdContent: BASIC_CLAUDE_MD,
      trackedFiles: ['src/index.ts', 'src/utils.ts', 'src/config.ts'],
      hasClaudeCommands: false,
      sessionPrompts: [],
    };
    const results = await runRepoScan(input);
    const ids = results.map((r) => r.id);
    expect(ids).not.toContain('undocumented-architecture');
  });

  // --- no-custom-commands ---

  it('flags no-custom-commands when same prompt repeats 3+ times and no commands exist', async () => {
    const input: RepoScanInput = {
      claudeMdContent: BASIC_CLAUDE_MD,
      trackedFiles: [],
      hasClaudeCommands: false,
      sessionPrompts: [
        'run the full test suite and fix any failures',
        'run the full test suite and fix any failures',
        'run the full test suite and fix any failures',
      ],
    };
    const results = await runRepoScan(input);
    const ids = results.map((r) => r.id);
    expect(ids).toContain('no-custom-commands');
  });

  it('does NOT flag no-custom-commands when hasClaudeCommands is true', async () => {
    const input: RepoScanInput = {
      claudeMdContent: BASIC_CLAUDE_MD,
      trackedFiles: [],
      hasClaudeCommands: true,
      sessionPrompts: [
        'run the full test suite and fix any failures',
        'run the full test suite and fix any failures',
        'run the full test suite and fix any failures',
      ],
    };
    const results = await runRepoScan(input);
    const ids = results.map((r) => r.id);
    expect(ids).not.toContain('no-custom-commands');
  });

  it('does NOT flag no-custom-commands when prompts repeat fewer than 3 times', async () => {
    const input: RepoScanInput = {
      claudeMdContent: BASIC_CLAUDE_MD,
      trackedFiles: [],
      hasClaudeCommands: false,
      sessionPrompts: [
        'run the full test suite',
        'run the full test suite',
        'fix the linting errors',
      ],
    };
    const results = await runRepoScan(input);
    const ids = results.map((r) => r.id);
    expect(ids).not.toContain('no-custom-commands');
  });

  it('does NOT flag no-custom-commands when prompts are all unique', async () => {
    const input: RepoScanInput = {
      claudeMdContent: BASIC_CLAUDE_MD,
      trackedFiles: [],
      hasClaudeCommands: false,
      sessionPrompts: ['do A', 'do B', 'do C', 'do D'],
    };
    const results = await runRepoScan(input);
    const ids = results.map((r) => r.id);
    expect(ids).not.toContain('no-custom-commands');
  });

  // --- null content ---

  it('handles null claudeMdContent gracefully', async () => {
    const input: RepoScanInput = {
      claudeMdContent: null,
      trackedFiles: ['packages/app/src/index.ts'],
      hasClaudeCommands: false,
      sessionPrompts: [],
    };
    const results = await runRepoScan(input);
    const ids = results.map((r) => r.id);
    // Should still detect monorepo structure and flag it
    expect(ids).toContain('missing-project-context');
  });
});
