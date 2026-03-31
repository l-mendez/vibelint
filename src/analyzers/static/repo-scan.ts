import type { CheckResult } from '../../schemas/index.js';

export interface RepoScanInput {
  claudeMdContent: string | null;
  trackedFiles: string[];
  hasClaudeCommands: boolean;
  sessionPrompts: string[];
}

/**
 * Keywords that indicate CLAUDE.md documents monorepo structure.
 */
const MONOREPO_KEYWORDS = ['monorepo', 'workspace', 'workspaces', 'packages', 'lerna', 'turborepo', 'nx'];

/**
 * Architecture patterns to detect and their required CLAUDE.md keywords.
 */
const ARCHITECTURE_PATTERNS: Array<{
  name: string;
  detect: (files: string[]) => boolean;
  keywords: string[];
}> = [
  {
    name: 'MVC',
    detect: (files) => {
      const hasControllers = files.some((f) => /\/controllers?\//i.test(f) || /controller\./i.test(f));
      const hasModels = files.some((f) => /\/models?\//i.test(f) || /model\./i.test(f));
      return hasControllers && hasModels;
    },
    keywords: ['mvc', 'model', 'view', 'controller'],
  },
  {
    name: 'component-based',
    detect: (files) => {
      return files.some((f) => /\/components?\//i.test(f));
    },
    keywords: ['component', 'components'],
  },
  {
    name: 'service-based',
    detect: (files) => {
      const hasServices = files.some((f) => /\/services?\//i.test(f) || /service\./i.test(f));
      const hasRepositories = files.some(
        (f) => /\/repositor(y|ies)\//i.test(f) || /repositor(y|ies)\./i.test(f),
      );
      return hasServices && hasRepositories;
    },
    keywords: ['service', 'repository', 'repositories'],
  },
];

/**
 * Counts how many times each prompt appears in the session prompts array.
 */
function findRepeatedPrompts(prompts: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const prompt of prompts) {
    const trimmed = prompt.trim();
    counts.set(trimmed, (counts.get(trimmed) ?? 0) + 1);
  }
  return counts;
}

/**
 * Runs repo-level scan checks.
 */
export async function runRepoScan(input: RepoScanInput): Promise<CheckResult[]> {
  const { claudeMdContent, trackedFiles, hasClaudeCommands, sessionPrompts } = input;
  const results: CheckResult[] = [];

  const contentLower = claudeMdContent?.toLowerCase() ?? '';

  // Check 1: missing-project-context
  const hasMultiplePackageJsons =
    trackedFiles.filter((f) => f.endsWith('package.json')).length > 1;
  const hasMonorepoStructure =
    hasMultiplePackageJsons ||
    trackedFiles.some((f) => /(^|\/)packages\//.test(f) || /(^|\/)apps\//.test(f));

  if (hasMonorepoStructure) {
    const mentionsMonorepo = MONOREPO_KEYWORDS.some((kw) => contentLower.includes(kw));
    if (!mentionsMonorepo) {
      results.push({
        id: 'missing-project-context',
        category: 'repo',
        severity: 'error',
        title: 'Monorepo structure undocumented in CLAUDE.md',
        description:
          'The repo appears to be a monorepo (multiple package.json files or packages/apps directories) but CLAUDE.md does not mention monorepo structure.',
        suggestion:
          'Add a section to CLAUDE.md explaining the monorepo structure, workspace layout, and how packages relate to each other.',
        evidence: [
          hasMultiplePackageJsons
            ? `Multiple package.json files detected (${trackedFiles.filter((f) => f.endsWith('package.json')).length})`
            : 'Monorepo directory structure detected (packages/ or apps/)',
        ],
        deduction: 10,
        autoFixable: false,
      });
    }
  }

  // Check 2: undocumented-architecture
  for (const arch of ARCHITECTURE_PATTERNS) {
    if (arch.detect(trackedFiles)) {
      const mentioned = arch.keywords.some((kw) => contentLower.includes(kw));
      if (!mentioned) {
        results.push({
          id: 'undocumented-architecture',
          category: 'repo',
          severity: 'warning',
          title: `Architecture pattern undocumented: ${arch.name}`,
          description: `The codebase appears to use a ${arch.name} pattern but CLAUDE.md does not describe the architecture.`,
          suggestion: `Add an architecture section to CLAUDE.md explaining the ${arch.name} pattern and how components relate.`,
          evidence: [`Detected pattern: ${arch.name}`],
          deduction: 5,
          autoFixable: false,
        });
      }
      // Only flag the first detected pattern
      break;
    }
  }

  // Check 3: no-custom-commands
  if (!hasClaudeCommands) {
    const promptCounts = findRepeatedPrompts(sessionPrompts);
    const repeatedPrompts = [...promptCounts.entries()].filter(([, count]) => count >= 3);

    if (repeatedPrompts.length > 0) {
      results.push({
        id: 'no-custom-commands',
        category: 'repo',
        severity: 'warning',
        title: 'No custom Claude commands defined',
        description:
          'Some prompts are repeated 3 or more times across sessions but no custom Claude commands exist in .claude/commands/.',
        suggestion:
          'Create custom commands in .claude/commands/ for frequently repeated prompts to save time and improve consistency.',
        evidence: repeatedPrompts
          .slice(0, 5)
          .map(([prompt, count]) => `"${prompt.slice(0, 60)}${prompt.length > 60 ? '…' : ''}" (used ${count}x)`),
        deduction: 3,
        autoFixable: false,
      });
    }
  }

  return results;
}
