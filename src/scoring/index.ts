import type { CheckResult, SessionScore, RepoHealth, Rank } from '../schemas/index.js';

/**
 * Maps a numeric score to a Rank and its display label.
 */
export function getRank(score: number): { rank: Rank; label: string } {
  if (score >= 95) return { rank: 'S', label: 'ONESHOT' };
  if (score >= 85) return { rank: 'A', label: 'Clean' };
  if (score >= 70) return { rank: 'B', label: 'Solid' };
  if (score >= 50) return { rank: 'C', label: 'Messy' };
  if (score >= 25) return { rank: 'D', label: 'Expensive' };
  return { rank: 'F', label: 'Bonfire' };
}

/**
 * Computes a SessionScore for a single session.
 * Starts at 100 and subtracts the deduction of each check with deduction > 0.
 */
export function computeSessionScore(
  sessionId: string,
  slug: string,
  checks: CheckResult[],
): SessionScore {
  const deductions = checks
    .filter((c) => c.deduction > 0)
    .map((c) => ({
      checkId: c.id,
      points: c.deduction,
      reason: c.title,
    }));

  const totalDeductions = deductions.reduce((sum, d) => sum + d.points, 0);
  const finalScore = Math.max(0, 100 - totalDeductions);
  const { rank, label: rankLabel } = getRank(finalScore);

  return {
    sessionId,
    slug,
    baseScore: 100,
    deductions,
    finalScore,
    rank,
    rankLabel,
  };
}

/**
 * Computes overall repo health from config checks and session scores.
 */
export function computeRepoHealth(
  configChecks: CheckResult[],
  sessionScores: SessionScore[],
): RepoHealth {
  const configDeductions = configChecks
    .filter((c) => c.deduction > 0)
    .reduce((sum, c) => sum + c.deduction, 0);
  const configScore = Math.max(0, 100 - configDeductions);

  const hasSessions = sessionScores.length > 0;
  const avgSessionScore = hasSessions
    ? Math.round(
        sessionScores.reduce((sum, s) => sum + s.finalScore, 0) / sessionScores.length,
      )
    : configScore;

  // When no sessions analyzed, overall = config score only
  // When sessions exist, weight equally: (config + sessions) / 2
  const overallScore = hasSessions
    ? Math.round((configScore + avgSessionScore) / 2)
    : configScore;
  const { rank, label: rankLabel } = getRank(overallScore);

  // Collect all deductions from config checks and session deductions,
  // deduplicate by checkId (keep highest points), sort descending, top 3.
  const deductionMap = new Map<string, { action: string; pointsBack: number }>();

  for (const c of configChecks) {
    if (c.deduction > 0) {
      const existing = deductionMap.get(c.id);
      if (!existing || c.deduction > existing.pointsBack) {
        deductionMap.set(c.id, { action: c.title, pointsBack: c.deduction });
      }
    }
  }

  for (const session of sessionScores) {
    for (const d of session.deductions) {
      const existing = deductionMap.get(d.checkId);
      if (!existing || d.points > existing.pointsBack) {
        deductionMap.set(d.checkId, { action: d.reason, pointsBack: d.points });
      }
    }
  }

  const topActions = Array.from(deductionMap.values())
    .sort((a, b) => b.pointsBack - a.pointsBack)
    .slice(0, 3);

  return {
    configScore,
    avgSessionScore,
    overallScore,
    rank,
    rankLabel,
    topActions,
  };
}
