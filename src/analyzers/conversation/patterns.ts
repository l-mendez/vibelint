import type { NormalizedSession, CheckResult, LLMCheckResponse } from '../../schemas/index.js';
import type { LLMQueryResult } from '../../llm/client.js';

export type QueryFn = (prompt: string) => Promise<LLMQueryResult<LLMCheckResponse>>;

/**
 * Builds LLM prompts for pattern-related checks.
 */
export function buildPatternPrompts(
  session: NormalizedSession,
  claudeMdContent: string | null,
): Record<string, string> {
  const transcriptSummary = session.messages
    .map((m, i) => `[${i + 1}] ${m.role.toUpperCase()}: ${m.content.slice(0, 300)}`)
    .join('\n');

  const initialPrompt = session.initialPrompt;
  const filesChanged = session.filesChanged.join(', ') || 'none';
  const claudeMdSection = claudeMdContent
    ? `\nCLAUDE.md content:\n${claudeMdContent.slice(0, 1000)}`
    : '\nNo CLAUDE.md content available.';

  return {
    'scope-creep': `You are analyzing an AI coding session for inefficiency patterns.

Initial task: ${initialPrompt}
Files changed: ${filesChanged}

Session transcript:
${transcriptSummary}

Check for "scope-creep": Did the session expand significantly beyond the original task scope? Did the AI or user start working on unrelated features or refactoring that wasn't part of the original request?

Respond ONLY with valid JSON in this exact format:
{"found": boolean, "occurrences": [{"description": "what happened", "evidence": "specific message excerpt"}]}`,

    'yak-shaving': `You are analyzing an AI coding session for inefficiency patterns.

Initial task: ${initialPrompt}
Files changed: ${filesChanged}

Session transcript:
${transcriptSummary}

Check for "yak-shaving": Did the session get derailed into fixing prerequisite problems that weren't part of the original task, leading to a chain of tangential tasks before the real work could start?

Respond ONLY with valid JSON in this exact format:
{"found": boolean, "occurrences": [{"description": "what happened", "evidence": "specific message excerpt"}]}`,

    'premature-implementation': `You are analyzing an AI coding session for inefficiency patterns.

Initial task: ${initialPrompt}

Session transcript:
${transcriptSummary}

Check for "premature-implementation": Did the AI start writing code before sufficiently understanding the requirements? Did this lead to having to redo the implementation after clarification?

Respond ONLY with valid JSON in this exact format:
{"found": boolean, "occurrences": [{"description": "what happened", "evidence": "specific message excerpt"}]}`,

    'context-starvation': `You are analyzing an AI coding session for inefficiency patterns.

Initial task: ${initialPrompt}
Files changed: ${filesChanged}
${claudeMdSection}

Session transcript:
${transcriptSummary}

Check for "context-starvation": Did the AI appear to lack necessary context about the codebase, leading to incorrect assumptions, asking basic questions that should be in CLAUDE.md, or making changes that conflict with the project conventions?

Respond ONLY with valid JSON in this exact format:
{"found": boolean, "occurrences": [{"description": "what happened", "evidence": "specific message excerpt"}]}`,
  };
}

const CHECK_META: Record<string, { severity: CheckResult['severity']; deduction: number; title: string; description: string }> = {
  'scope-creep': {
    severity: 'warning',
    deduction: 5,
    title: 'Scope Creep Detected',
    description: 'The session expanded significantly beyond the original task scope.',
  },
  'yak-shaving': {
    severity: 'warning',
    deduction: 5,
    title: 'Yak Shaving Detected',
    description: 'The session was derailed into fixing prerequisite problems unrelated to the original task.',
  },
  'premature-implementation': {
    severity: 'warning',
    deduction: 3,
    title: 'Premature Implementation Detected',
    description: 'The AI started implementing before sufficiently understanding the requirements.',
  },
  'context-starvation': {
    severity: 'error',
    deduction: 8,
    title: 'Context Starvation Detected',
    description: 'The AI lacked necessary context, leading to incorrect assumptions or convention violations.',
  },
};

/**
 * Runs all pattern checks via the provided queryFn and returns CheckResult[].
 */
export async function analyzePatterns(
  session: NormalizedSession,
  claudeMdContent: string | null,
  queryFn: QueryFn,
): Promise<CheckResult[]> {
  const prompts = buildPatternPrompts(session, claudeMdContent);
  const checkIds = Object.keys(prompts);

  const results = await Promise.all(
    checkIds.map(async (checkId) => {
      const result = await queryFn(prompts[checkId]);
      if (!result.success || result.data === null) return [];
      if (!result.data.found || result.data.occurrences.length === 0) return [];

      const meta = CHECK_META[checkId];
      const checkResult: CheckResult = {
        id: checkId,
        category: 'conversation',
        severity: meta.severity,
        title: meta.title,
        description: meta.description,
        evidence: result.data.occurrences.map((o) => `${o.description}: ${o.evidence}`),
        deduction: meta.deduction,
        autoFixable: false,
      };
      return [checkResult];
    }),
  );

  return results.flat();
}
