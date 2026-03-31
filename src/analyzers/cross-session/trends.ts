import type { NormalizedSession, CheckResult, SessionScore, LLMCheckResponse } from '../../schemas/index.js';
import type { LLMQueryResult } from '../../llm/client.js';

export type QueryFn = (prompt: string) => Promise<LLMQueryResult<LLMCheckResponse>>;

/**
 * Computes the ratio of common files between two arrays to the minimum of their lengths.
 * Returns 0 if either array is empty.
 */
export function fileOverlap(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setB = new Set(b);
  const intersection = a.filter((f) => setB.has(f));
  return intersection.length / Math.min(a.length, b.length);
}

function avg(nums: number[]): number {
  if (nums.length === 0) return 0;
  return nums.reduce((sum, n) => sum + n, 0) / nums.length;
}

/**
 * Checks if efficiency is trending up or down over time (requires 4+ sessions).
 * Returns a CheckResult for degrading-efficiency, improving-efficiency, or null.
 */
function checkEfficiencyTrend(
  sorted: NormalizedSession[],
  scoreMap: Map<string, SessionScore>,
): CheckResult | null {
  if (sorted.length < 4) return null;

  const mid = Math.floor(sorted.length / 2);
  const firstHalf = sorted.slice(0, mid);
  const secondHalf = sorted.slice(mid);

  const firstScores = firstHalf.map((s) => scoreMap.get(s.id)?.finalScore ?? 0);
  const secondScores = secondHalf.map((s) => scoreMap.get(s.id)?.finalScore ?? 0);

  const firstAvg = avg(firstScores);
  const secondAvg = avg(secondScores);

  if (firstAvg === 0) return null;

  const changePct = (secondAvg - firstAvg) / firstAvg;

  if (changePct <= -0.2) {
    return {
      id: 'degrading-efficiency',
      category: 'cross-session',
      severity: 'warning',
      title: 'Efficiency Degrading Over Time',
      description: `Average session score dropped from ${firstAvg.toFixed(1)} (older sessions) to ${secondAvg.toFixed(1)} (recent sessions), a ${Math.abs(changePct * 100).toFixed(0)}% decline.`,
      suggestion: 'Review recent sessions for recurring issues and update CLAUDE.md with clearer guidelines.',
      evidence: [
        `First half average: ${firstAvg.toFixed(1)}`,
        `Second half average: ${secondAvg.toFixed(1)}`,
      ],
      deduction: 5,
      autoFixable: false,
    };
  }

  if (changePct >= 0.2) {
    return {
      id: 'improving-efficiency',
      category: 'cross-session',
      severity: 'info',
      title: 'Efficiency Improving Over Time',
      description: `Average session score improved from ${firstAvg.toFixed(1)} (older sessions) to ${secondAvg.toFixed(1)} (recent sessions), a ${(changePct * 100).toFixed(0)}% improvement.`,
      evidence: [
        `First half average: ${firstAvg.toFixed(1)}`,
        `Second half average: ${secondAvg.toFixed(1)}`,
      ],
      deduction: 0,
      autoFixable: false,
    };
  }

  return null;
}

/**
 * Checks if config may be stale based on last 4 sessions averaging below 60.
 * Requires 4+ sessions.
 */
function checkConfigDrift(
  sorted: NormalizedSession[],
  scoreMap: Map<string, SessionScore>,
): CheckResult | null {
  if (sorted.length < 4) return null;

  const last4 = sorted.slice(-4);
  const last4Scores = last4.map((s) => scoreMap.get(s.id)?.finalScore ?? 0);
  const last4Avg = avg(last4Scores);

  if (last4Avg >= 60) return null;

  return {
    id: 'config-drift',
    category: 'cross-session',
    severity: 'warning',
    title: 'Possible Config Drift Detected',
    description: `The last 4 sessions averaged ${last4Avg.toFixed(1)} points, below the 60-point threshold. Your CLAUDE.md or project configuration may be stale or misaligned.`,
    suggestion: 'Review and update your CLAUDE.md to better reflect current project conventions and requirements.',
    evidence: last4.map((s) => {
      const score = scoreMap.get(s.id)?.finalScore ?? 0;
      return `${s.slug}: ${score} points`;
    }),
    deduction: 5,
    autoFixable: false,
  };
}

/**
 * Checks for duplicate work across sessions using file overlap as a pre-filter.
 * Only calls LLM for pairs with >= 50% file overlap.
 */
async function checkDuplicateWork(
  sorted: NormalizedSession[],
  queryFn: QueryFn,
): Promise<CheckResult[]> {
  const results: CheckResult[] = [];

  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const a = sorted[i];
      const b = sorted[j];

      const overlap = fileOverlap(a.filesChanged, b.filesChanged);
      if (overlap < 0.5) continue;

      const prompt = `You are analyzing two AI coding sessions to determine if they performed duplicate work.

Session 1 (${a.startedAt}):
Prompt: ${a.initialPrompt}
Files changed: ${a.filesChanged.join(', ')}

Session 2 (${b.startedAt}):
Prompt: ${b.initialPrompt}
Files changed: ${b.filesChanged.join(', ')}

Check for "duplicate-work": Are these two sessions doing essentially the same work? Would the second session be redundant given the first? Consider whether the prompts describe the same task and the same files were modified for the same purpose.

Respond ONLY with valid JSON in this exact format:
{"found": boolean, "occurrences": [{"description": "what the duplicate work is", "evidence": "specific evidence from the prompts or files"}]}`;

      const result = await queryFn(prompt);
      if (!result.success || result.data === null) continue;
      if (!result.data.found || result.data.occurrences.length === 0) continue;

      results.push({
        id: 'duplicate-work',
        category: 'cross-session',
        severity: 'warning',
        title: 'Duplicate Work Detected Across Sessions',
        description: `Sessions "${a.slug}" and "${b.slug}" appear to be doing the same work (${(overlap * 100).toFixed(0)}% file overlap).`,
        suggestion: 'Review these sessions to understand why the work was repeated and add context to CLAUDE.md to prevent future duplication.',
        evidence: [
          `Session 1: ${a.slug} - ${a.initialPrompt}`,
          `Session 2: ${b.slug} - ${b.initialPrompt}`,
          ...result.data.occurrences.map((o) => `${o.description}: ${o.evidence}`),
        ],
        deduction: 8,
        autoFixable: false,
      });
    }
  }

  return results;
}

/**
 * Checks for recurring corrections across sessions.
 * Gathers all correction-spiral checks; if 3+, asks LLM if they share a topic.
 */
async function checkRecurringCorrections(
  perSessionChecks: CheckResult[],
  queryFn: QueryFn,
): Promise<CheckResult[]> {
  const correctionChecks = perSessionChecks.filter((c) => c.id === 'correction-spiral');

  if (correctionChecks.length < 3) return [];

  const descriptions = correctionChecks.map((c, i) => `[${i + 1}] ${c.description}`).join('\n');

  const prompt = `You are analyzing recurring correction patterns across multiple AI coding sessions.

The following correction-spiral issues were found across ${correctionChecks.length} sessions:
${descriptions}

Check for "recurring-correction": Are 3 or more of these corrections about the same underlying topic or issue? If the AI is repeatedly making the same type of mistake across different sessions, that indicates a systemic problem that should be addressed in the project configuration.

Respond ONLY with valid JSON in this exact format:
{"found": boolean, "occurrences": [{"description": "what the recurring topic is", "evidence": "which corrections share this topic"}]}`;

  const result = await queryFn(prompt);
  if (!result.success || result.data === null) return [];
  if (!result.data.found || result.data.occurrences.length === 0) return [];

  return [
    {
      id: 'recurring-correction',
      category: 'cross-session',
      severity: 'error',
      title: 'Recurring Corrections Across Sessions',
      description: `The AI is being corrected on the same issue across ${correctionChecks.length} sessions, indicating a systemic problem.`,
      suggestion: 'Add explicit guidance to CLAUDE.md to address this recurring issue so the AI stops making the same mistake.',
      evidence: result.data.occurrences.map((o) => `${o.description}: ${o.evidence}`),
      deduction: 10,
      autoFixable: false,
    },
  ];
}

/**
 * Analyzes trends across multiple sessions.
 */
export async function analyzeTrends(
  sessions: NormalizedSession[],
  scores: SessionScore[],
  perSessionChecks: CheckResult[],
  queryFn: QueryFn,
): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  if (sessions.length < 2) return results;

  const sorted = [...sessions].sort(
    (a, b) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime(),
  );
  const scoreMap = new Map(scores.map((s) => [s.sessionId, s]));

  // efficiency trend (needs 4+ sessions)
  const trendResult = checkEfficiencyTrend(sorted, scoreMap);
  if (trendResult) results.push(trendResult);

  // config drift (needs 4+ sessions)
  const driftResult = checkConfigDrift(sorted, scoreMap);
  if (driftResult) results.push(driftResult);

  // duplicate work (LLM)
  results.push(...(await checkDuplicateWork(sorted, queryFn)));

  // recurring corrections (LLM)
  results.push(...(await checkRecurringCorrections(perSessionChecks, queryFn)));

  return results;
}
