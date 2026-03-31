import { describe, it, expect } from 'vitest';
import {
  renderScoreBar,
  renderCheckLine,
  renderSessionReport,
} from '../../src/reporters/terminal.js';
import type { CheckResult, SessionScore } from '../../src/schemas/index.js';

// Strip ANSI escape codes for plain-text assertions
function strip(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/\x1B\[[0-9;]*m/g, '');
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeCheck(overrides: Partial<CheckResult> & { id: string }): CheckResult {
  return {
    category: 'conversation',
    severity: 'warning',
    title: `Title for ${overrides.id}`,
    description: `Description for ${overrides.id}`,
    deduction: 0,
    autoFixable: false,
    ...overrides,
  };
}

function makeSessionScore(finalScore: number): SessionScore {
  const { rank, rankLabel } = (() => {
    if (finalScore >= 95) return { rank: 'S' as const, rankLabel: 'ONESHOT' };
    if (finalScore >= 85) return { rank: 'A' as const, rankLabel: 'Clean' };
    if (finalScore >= 70) return { rank: 'B' as const, rankLabel: 'Solid' };
    if (finalScore >= 50) return { rank: 'C' as const, rankLabel: 'Messy' };
    if (finalScore >= 25) return { rank: 'D' as const, rankLabel: 'Expensive' };
    return { rank: 'F' as const, rankLabel: 'Bonfire' };
  })();

  return {
    sessionId: 'sess-test',
    slug: 'test-session',
    baseScore: 100,
    deductions: [],
    finalScore,
    rank,
    rankLabel,
  };
}

// ---------------------------------------------------------------------------
// renderScoreBar
// ---------------------------------------------------------------------------

describe('renderScoreBar', () => {
  it('contains "100/100", "S", and "ONESHOT" for score 100', () => {
    const bar = strip(renderScoreBar(100));
    expect(bar).toContain('100/100');
    expect(bar).toContain('S');
    expect(bar).toContain('ONESHOT');
  });

  it('contains "70/100" and "B" for score 70', () => {
    const bar = strip(renderScoreBar(70));
    expect(bar).toContain('70/100');
    expect(bar).toContain('B');
  });

  it('contains "0/100" and "F" for score 0', () => {
    const bar = strip(renderScoreBar(0));
    expect(bar).toContain('0/100');
    expect(bar).toContain('F');
  });

  it('contains "95/100" and "S" for score 95', () => {
    const bar = strip(renderScoreBar(95));
    expect(bar).toContain('95/100');
    expect(bar).toContain('S');
  });

  it('contains "85/100" and "A" for score 85', () => {
    const bar = strip(renderScoreBar(85));
    expect(bar).toContain('85/100');
    expect(bar).toContain('A');
  });

  it('has 20 block characters (filled + empty) in the bar', () => {
    const bar = strip(renderScoreBar(50));
    const filled = (bar.match(/\u2588/g) ?? []).length;
    const empty = (bar.match(/\u2591/g) ?? []).length;
    expect(filled + empty).toBe(20);
  });
});

// ---------------------------------------------------------------------------
// renderCheckLine
// ---------------------------------------------------------------------------

describe('renderCheckLine', () => {
  it('renders error check with cross, id, and deduction', () => {
    const check = makeCheck({ id: 'correction-spiral', severity: 'error', deduction: 10, title: 'Correction Spiral' });
    const line = strip(renderCheckLine(check));
    expect(line).toContain('\u2717'); // cross
    expect(line).toContain('correction-spiral');
    expect(line).toContain('-10pts');
    expect(line).toContain('Correction Spiral');
  });

  it('renders warning check with triangle icon', () => {
    const check = makeCheck({ id: 'long-session', severity: 'warning', deduction: 5, title: 'Long Session' });
    const line = strip(renderCheckLine(check));
    expect(line).toContain('\u26A0'); // warning triangle
    expect(line).toContain('long-session');
    expect(line).toContain('-5pts');
  });

  it('renders info check with info icon', () => {
    const check = makeCheck({ id: 'info-check', severity: 'info', deduction: 0, title: 'Info Check' });
    const line = strip(renderCheckLine(check));
    expect(line).toContain('\u2139'); // info icon
    expect(line).toContain('info-check');
  });

  it('renders pass line with checkmark and label', () => {
    const line = strip(renderCheckLine(null, 'my-check-id', 'My Check Label'));
    expect(line).toContain('\u2713'); // checkmark
    expect(line).toContain('my-check-id');
    expect(line).toContain('My Check Label');
  });

  it('pads check id to 28 chars', () => {
    const check = makeCheck({ id: 'short', severity: 'error', deduction: 1 });
    const line = strip(renderCheckLine(check));
    // 'short' padded to 28 chars — check there's space after the id
    expect(line).toMatch(/short\s{23}/);
  });
});

// ---------------------------------------------------------------------------
// renderSessionReport
// ---------------------------------------------------------------------------

describe('renderSessionReport', () => {
  it('produces a string containing the session slug', () => {
    const score = makeSessionScore(90);
    const checks: CheckResult[] = [];
    const stats = { messages: 10, tokens: 5000, files: 3, model: 'claude-sonnet-4-6' };
    const report = strip(renderSessionReport(score, checks, stats));
    expect(report).toContain('test-session');
  });

  it('contains model, messages, tokens info', () => {
    const score = makeSessionScore(80);
    const checks: CheckResult[] = [];
    const stats = { messages: 20, tokens: 10000, files: 5, model: 'claude-opus' };
    const report = strip(renderSessionReport(score, checks, stats));
    expect(report).toContain('claude-opus');
    expect(report).toContain('20');
    expect(report).toContain('10k');
  });

  it('contains the score bar', () => {
    const score = makeSessionScore(75);
    const checks: CheckResult[] = [];
    const stats = { messages: 5, tokens: 1000, files: 1, model: 'claude-haiku' };
    const report = strip(renderSessionReport(score, checks, stats));
    expect(report).toContain('75/100');
    expect(report).toContain('B');
  });

  it('includes check lines for findings', () => {
    const score = makeSessionScore(85);
    const checks: CheckResult[] = [
      makeCheck({ id: 'test-check', severity: 'error', deduction: 15, title: 'Test Failure' }),
    ];
    const stats = { messages: 8, tokens: 3000, files: 2, model: 'claude-sonnet-4-6' };
    const report = strip(renderSessionReport(score, checks, stats));
    expect(report).toContain('test-check');
    expect(report).toContain('Test Failure');
  });
});
