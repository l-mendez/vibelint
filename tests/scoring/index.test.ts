import { describe, it, expect } from 'vitest';
import { getRank, computeSessionScore, computeRepoHealth } from '../../src/scoring/index.js';
import type { CheckResult, SessionScore } from '../../src/schemas/index.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeCheck(overrides: Partial<CheckResult> & { id: string; deduction: number }): CheckResult {
  return {
    category: 'conversation',
    severity: 'warning',
    title: `Check ${overrides.id}`,
    description: `Description for ${overrides.id}`,
    deduction: overrides.deduction,
    autoFixable: false,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// getRank
// ---------------------------------------------------------------------------

describe('getRank', () => {
  it('returns S for scores 95-100', () => {
    expect(getRank(100)).toMatchObject({ rank: 'S', label: 'ONESHOT' });
    expect(getRank(95)).toMatchObject({ rank: 'S', label: 'ONESHOT' });
  });

  it('returns A for scores 85-94', () => {
    expect(getRank(94)).toMatchObject({ rank: 'A', label: 'Clean' });
    expect(getRank(85)).toMatchObject({ rank: 'A', label: 'Clean' });
  });

  it('returns B for scores 70-84', () => {
    expect(getRank(84)).toMatchObject({ rank: 'B', label: 'Solid' });
    expect(getRank(70)).toMatchObject({ rank: 'B', label: 'Solid' });
  });

  it('returns C for scores 50-69', () => {
    expect(getRank(69)).toMatchObject({ rank: 'C', label: 'Messy' });
    expect(getRank(50)).toMatchObject({ rank: 'C', label: 'Messy' });
  });

  it('returns D for scores 25-49', () => {
    expect(getRank(49)).toMatchObject({ rank: 'D', label: 'Expensive' });
    expect(getRank(25)).toMatchObject({ rank: 'D', label: 'Expensive' });
  });

  it('returns F for scores 0-24', () => {
    expect(getRank(24)).toMatchObject({ rank: 'F', label: 'Bonfire' });
    expect(getRank(0)).toMatchObject({ rank: 'F', label: 'Bonfire' });
  });
});

// ---------------------------------------------------------------------------
// computeSessionScore
// ---------------------------------------------------------------------------

describe('computeSessionScore', () => {
  it('returns 100 with no checks', () => {
    const result = computeSessionScore('sess-1', 'my-slug', []);
    expect(result.finalScore).toBe(100);
    expect(result.rank).toBe('S');
    expect(result.rankLabel).toBe('ONESHOT');
    expect(result.deductions).toHaveLength(0);
    expect(result.baseScore).toBe(100);
    expect(result.sessionId).toBe('sess-1');
    expect(result.slug).toBe('my-slug');
  });

  it('returns 100 when all checks have zero deduction', () => {
    const checks = [makeCheck({ id: 'no-issue', deduction: 0, severity: 'info' })];
    const result = computeSessionScore('sess-2', 'slug-2', checks);
    expect(result.finalScore).toBe(100);
    expect(result.deductions).toHaveLength(0);
  });

  it('deducts correctly: -10 + -5 = 85, rank A', () => {
    const checks = [
      makeCheck({ id: 'check-a', deduction: 10, severity: 'error' }),
      makeCheck({ id: 'check-b', deduction: 5, severity: 'warning' }),
    ];
    const result = computeSessionScore('sess-3', 'slug-3', checks);
    expect(result.finalScore).toBe(85);
    expect(result.rank).toBe('A');
    expect(result.rankLabel).toBe('Clean');
    expect(result.deductions).toHaveLength(2);
    expect(result.deductions[0]).toMatchObject({ checkId: 'check-a', points: 10 });
    expect(result.deductions[1]).toMatchObject({ checkId: 'check-b', points: 5 });
  });

  it('floors at 0 when deductions exceed 100', () => {
    const checks = [
      makeCheck({ id: 'big-penalty', deduction: 60 }),
      makeCheck({ id: 'another-penalty', deduction: 60 }),
    ];
    const result = computeSessionScore('sess-4', 'slug-4', checks);
    expect(result.finalScore).toBe(0);
    expect(result.rank).toBe('F');
  });
});

// ---------------------------------------------------------------------------
// computeRepoHealth
// ---------------------------------------------------------------------------

describe('computeRepoHealth', () => {
  it('returns 100/100 with no sessions and no config issues', () => {
    const health = computeRepoHealth([], []);
    expect(health.configScore).toBe(100);
    expect(health.avgSessionScore).toBe(100);
    expect(health.overallScore).toBe(100);
    expect(health.rank).toBe('S');
    expect(health.topActions).toHaveLength(0);
  });

  it('computes configScore from config checks (no sessions = config only)', () => {
    const configChecks: CheckResult[] = [
      makeCheck({ id: 'missing-claude-md', category: 'config', deduction: 15, severity: 'error' }),
    ];
    const health = computeRepoHealth(configChecks, []);
    expect(health.configScore).toBe(85);
    expect(health.avgSessionScore).toBe(85); // no sessions → mirrors configScore
    expect(health.overallScore).toBe(85);    // no sessions → configScore only
    expect(health.topActions).toHaveLength(1);
    expect(health.topActions[0].pointsBack).toBe(15);
  });

  it('computes average session score correctly', () => {
    const session1: SessionScore = {
      sessionId: 's1',
      slug: 'slug-1',
      baseScore: 100,
      deductions: [{ checkId: 'c1', points: 20, reason: 'Issue A' }],
      finalScore: 80,
      rank: 'B',
      rankLabel: 'Solid',
    };
    const session2: SessionScore = {
      sessionId: 's2',
      slug: 'slug-2',
      baseScore: 100,
      deductions: [{ checkId: 'c2', points: 10, reason: 'Issue B' }],
      finalScore: 90,
      rank: 'A',
      rankLabel: 'Clean',
    };
    const health = computeRepoHealth([], [session1, session2]);
    // avg = (80 + 90) / 2 = 85
    expect(health.avgSessionScore).toBe(85);
    expect(health.configScore).toBe(100);
    // overallScore = round((100 + 85) / 2) = 93 (rounded)
    expect(health.overallScore).toBe(93);
  });

  it('topActions are deduplicated and sorted by points descending, top 3', () => {
    const session1: SessionScore = {
      sessionId: 's1',
      slug: 'slug-1',
      baseScore: 100,
      deductions: [
        { checkId: 'dup-check', points: 5, reason: 'Dup Issue' },
        { checkId: 'big-check', points: 20, reason: 'Big Issue' },
      ],
      finalScore: 75,
      rank: 'B',
      rankLabel: 'Solid',
    };
    const session2: SessionScore = {
      sessionId: 's2',
      slug: 'slug-2',
      baseScore: 100,
      deductions: [
        // Same checkId as above — should keep the one with higher points
        { checkId: 'dup-check', points: 10, reason: 'Dup Issue' },
        { checkId: 'medium-check', points: 15, reason: 'Medium Issue' },
        { checkId: 'small-check', points: 3, reason: 'Small Issue' },
      ],
      finalScore: 72,
      rank: 'B',
      rankLabel: 'Solid',
    };

    const health = computeRepoHealth([], [session1, session2]);
    // After dedup: big-check=20, medium-check=15, dup-check=10, small-check=3
    // Top 3: big-check, medium-check, dup-check
    expect(health.topActions).toHaveLength(3);
    expect(health.topActions[0].pointsBack).toBe(20);
    expect(health.topActions[1].pointsBack).toBe(15);
    expect(health.topActions[2].pointsBack).toBe(10);
  });
});
