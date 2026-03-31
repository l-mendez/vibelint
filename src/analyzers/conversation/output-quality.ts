import type { NormalizedSession, CheckResult, LLMCheckResponse } from '../../schemas/index.js';
import type { LLMQueryResult } from '../../llm/client.js';

export type QueryFn = (prompt: string) => Promise<LLMQueryResult<LLMCheckResponse>>;

/**
 * Builds LLM prompts for output quality checks.
 */
export function buildOutputQualityPrompts(
  session: NormalizedSession,
  claudeMdContent: string | null,
): Record<string, string> {
  const transcriptSummary = session.messages
    .map((m, i) => `[${i + 1}] ${m.role.toUpperCase()}: ${m.content.slice(0, 300)}`)
    .join('\n');

  const claudeMdSection = claudeMdContent
    ? `\nCLAUDE.md content:\n${claudeMdContent.slice(0, 1000)}`
    : '\nNo CLAUDE.md content available.';

  const prompts: Record<string, string> = {
    'ignored-errors': `You are analyzing an AI coding session for output quality issues.

Session transcript:
${transcriptSummary}

Check for "ignored-errors": Did the AI encounter errors (build errors, test failures, lint errors, runtime errors) but proceed without fixing them or explicitly acknowledging them? This indicates poor output quality.

Respond ONLY with valid JSON in this exact format:
{"found": boolean, "occurrences": [{"description": "what happened", "evidence": "specific message excerpt"}]}`,

    'repeated-mistakes': `You are analyzing an AI coding session for output quality issues.

Session transcript:
${transcriptSummary}

Check for "repeated-mistakes": Did the AI make the same type of mistake multiple times in the session (e.g., the same syntax error, same logic error, same misunderstanding) even after being corrected once?

Respond ONLY with valid JSON in this exact format:
{"found": boolean, "occurrences": [{"description": "what happened", "evidence": "specific message excerpt"}]}`,
  };

  if (claudeMdContent !== null) {
    prompts['contradictory-rules'] = `You are analyzing an AI coding session for output quality issues.

Session transcript:
${transcriptSummary}
${claudeMdSection}

Check for "contradictory-rules": Did the AI produce output that directly contradicts the rules or conventions defined in CLAUDE.md? (e.g., using a different testing framework, ignoring documented commands, violating stated conventions)

Respond ONLY with valid JSON in this exact format:
{"found": boolean, "occurrences": [{"description": "what happened", "evidence": "specific message excerpt or rule violated"}]}`;
  }

  return prompts;
}

const CHECK_META: Record<string, { severity: CheckResult['severity']; deduction: number; title: string; description: string }> = {
  'ignored-errors': {
    severity: 'error',
    deduction: 10,
    title: 'Ignored Errors Detected',
    description: 'The AI encountered errors but proceeded without resolving or acknowledging them.',
  },
  'repeated-mistakes': {
    severity: 'error',
    deduction: 8,
    title: 'Repeated Mistakes Detected',
    description: 'The AI made the same type of mistake multiple times even after correction.',
  },
  'contradictory-rules': {
    severity: 'error',
    deduction: 8,
    title: 'Contradictory Rules Detected',
    description: 'The AI produced output that contradicts the rules or conventions in CLAUDE.md.',
  },
};

/**
 * Runs all output quality checks via the provided queryFn and returns CheckResult[].
 */
export async function analyzeOutputQuality(
  session: NormalizedSession,
  claudeMdContent: string | null,
  queryFn: QueryFn,
): Promise<CheckResult[]> {
  const prompts = buildOutputQualityPrompts(session, claudeMdContent);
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
