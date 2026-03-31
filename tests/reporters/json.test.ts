import { describe, it, expect } from 'vitest';
import { renderJsonReport } from '../../src/reporters/json.js';
import type { CheckResult, SessionScore, RepoHealth } from '../../src/schemas/index.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeCheck(id: string): CheckResult {
  return {
    id,
    category: 'config',
    severity: 'warning',
    title: `Check ${id}`,
    description: `Description for ${id}`,
    deduction: 5,
    autoFixable: false,
  };
}

const sampleHealth: RepoHealth = {
  configScore: 90,
  avgSessionScore: 85,
  overallScore: 88,
  rank: 'A',
  rankLabel: 'Clean',
  topActions: [{ action: 'Fix CLAUDE.md', pointsBack: 10 }],
};

const sampleSession: SessionScore = {
  sessionId: 'sess-1',
  slug: 'add-feature',
  baseScore: 100,
  deductions: [{ checkId: 'test-check', points: 5, reason: 'Test reason' }],
  finalScore: 95,
  rank: 'S',
  rankLabel: 'ONESHOT',
};

// ---------------------------------------------------------------------------
// renderJsonReport
// ---------------------------------------------------------------------------

describe('renderJsonReport', () => {
  it('produces valid JSON', () => {
    const checks = [makeCheck('check-1'), makeCheck('check-2')];
    const output = renderJsonReport({
      checks,
      sessionScores: [sampleSession],
      repoHealth: sampleHealth,
    });

    expect(() => JSON.parse(output)).not.toThrow();
  });

  it('contains the checks array in output', () => {
    const checks = [makeCheck('my-check')];
    const output = renderJsonReport({
      checks,
      sessionScores: [],
      repoHealth: sampleHealth,
    });

    const parsed = JSON.parse(output);
    expect(Array.isArray(parsed.checks)).toBe(true);
    expect(parsed.checks).toHaveLength(1);
    expect(parsed.checks[0].id).toBe('my-check');
  });

  it('contains the repoHealth in output', () => {
    const output = renderJsonReport({
      checks: [],
      sessionScores: [],
      repoHealth: sampleHealth,
    });

    const parsed = JSON.parse(output);
    expect(parsed.repoHealth).toBeDefined();
    expect(parsed.repoHealth.overallScore).toBe(88);
    expect(parsed.repoHealth.rank).toBe('A');
  });

  it('contains sessionScores in output', () => {
    const output = renderJsonReport({
      checks: [],
      sessionScores: [sampleSession],
      repoHealth: sampleHealth,
    });

    const parsed = JSON.parse(output);
    expect(Array.isArray(parsed.sessionScores)).toBe(true);
    expect(parsed.sessionScores[0].sessionId).toBe('sess-1');
    expect(parsed.sessionScores[0].finalScore).toBe(95);
  });

  it('produces pretty-printed JSON (indented with 2 spaces)', () => {
    const output = renderJsonReport({
      checks: [],
      sessionScores: [],
      repoHealth: sampleHealth,
    });

    // Pretty-printed JSON should contain newlines and spaces
    expect(output).toContain('\n');
    expect(output).toContain('  ');
  });
});
