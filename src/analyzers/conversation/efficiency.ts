import type { NormalizedSession, CheckResult, LLMCheckResponse } from '../../schemas/index.js';
import type { LLMQueryResult } from '../../llm/client.js';

export type QueryFn = (prompt: string) => Promise<LLMQueryResult<LLMCheckResponse>>;

/**
 * Builds LLM prompts for efficiency-related checks.
 */
export function buildEfficiencyPrompts(session: NormalizedSession): Record<string, string> {
  const transcriptSummary = session.messages
    .map((m, i) => `[${i + 1}] ${m.role.toUpperCase()}: ${m.content.slice(0, 300)}`)
    .join('\n');

  const toolCallSummary = session.messages
    .filter((m) => m.toolCalls && m.toolCalls.length > 0)
    .map((m) => `Tools used: ${m.toolCalls!.map((t) => t.name).join(', ')}`)
    .join('\n');

  return {
    'correction-spiral': `You are analyzing an AI coding session for inefficiency patterns.

Session transcript:
${transcriptSummary}

Check for "correction-spiral": Does the user repeatedly correct the AI on the same issue (same thing corrected 3+ times)? This indicates the AI failed to understand the user's intent and the user had to keep redirecting it.

Respond ONLY with valid JSON in this exact format:
{"found": boolean, "occurrences": [{"description": "what happened", "evidence": "specific message excerpt"}]}`,

    'test-failure-loops': `You are analyzing an AI coding session for inefficiency patterns.

Session transcript:
${transcriptSummary}

Check for "test-failure-loops": Does the AI repeatedly attempt to fix failing tests but keeps making them fail again (3+ failed fix attempts on the same test)? This wastes token budget.

Respond ONLY with valid JSON in this exact format:
{"found": boolean, "occurrences": [{"description": "what happened", "evidence": "specific message excerpt"}]}`,

    'token-bonfire': `You are analyzing an AI coding session for inefficiency patterns.

Session transcript:
${transcriptSummary}

Total tokens used: ${session.totalInputTokens} input, ${session.totalOutputTokens} output.
Messages: ${session.messages.length}
Files changed: ${session.filesChanged.length}

Check for "token-bonfire": Was there disproportionately high token usage relative to the work done? (e.g., massive token counts for tiny changes, extremely verbose responses for simple tasks)

Respond ONLY with valid JSON in this exact format:
{"found": boolean, "occurrences": [{"description": "what happened", "evidence": "specific metric or message excerpt"}]}`,

    'abandoned-session': `You are analyzing an AI coding session for inefficiency patterns.

Session transcript:
${transcriptSummary}

Files changed: ${session.filesChanged.join(', ') || 'none'}

Check for "abandoned-session": Did the session end abruptly without completing the stated goal? Does the conversation just stop without a clear conclusion or the user explicitly giving up partway through?

Respond ONLY with valid JSON in this exact format:
{"found": boolean, "occurrences": [{"description": "what happened", "evidence": "specific message excerpt"}]}`,

    'redundant-file-reads': `You are analyzing an AI coding session for inefficiency patterns.

Tool calls made during session:
${toolCallSummary || 'No tool calls recorded.'}

Session transcript:
${transcriptSummary}

Check for "redundant-file-reads": Did the AI read the same file multiple times unnecessarily within the same session when it already had the content? (3+ reads of the same file without edits in between)

Respond ONLY with valid JSON in this exact format:
{"found": boolean, "occurrences": [{"description": "what happened", "evidence": "specific tool call or message excerpt"}]}`,
  };
}

const CHECK_META: Record<string, { severity: CheckResult['severity']; deduction: number; title: string; description: string }> = {
  'correction-spiral': {
    severity: 'error',
    deduction: 10,
    title: 'Correction Spiral Detected',
    description: 'The user repeatedly corrected the AI on the same issue, indicating repeated misunderstanding.',
  },
  'test-failure-loops': {
    severity: 'error',
    deduction: 10,
    title: 'Test Failure Loop Detected',
    description: 'The AI repeatedly attempted to fix the same failing tests without success.',
  },
  'token-bonfire': {
    severity: 'warning',
    deduction: 5,
    title: 'Token Bonfire Detected',
    description: 'Disproportionately high token usage relative to the work accomplished.',
  },
  'abandoned-session': {
    severity: 'error',
    deduction: 15,
    title: 'Session Abandoned',
    description: 'The session ended without completing the stated goal.',
  },
  'redundant-file-reads': {
    severity: 'warning',
    deduction: 2,
    title: 'Redundant File Reads Detected',
    description: 'The AI read the same file multiple times unnecessarily.',
  },
};

/**
 * Runs all efficiency checks via the provided queryFn and returns CheckResult[].
 */
export async function analyzeEfficiency(
  session: NormalizedSession,
  queryFn: QueryFn,
): Promise<CheckResult[]> {
  const prompts = buildEfficiencyPrompts(session);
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
