import { describe, it, expect } from 'vitest';
import { analyzeTrends, fileOverlap } from '../../../src/analyzers/cross-session/trends.js';
import type { NormalizedSession, SessionScore, CheckResult } from '../../../src/schemas/index.js';
import type { LLMCheckResponse } from '../../../src/schemas/index.js';
import type { QueryFn } from '../../../src/analyzers/cross-session/trends.js';

function makeSession(id: string, prompt: string, files: string[], daysAgo: number): NormalizedSession {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  return {
    id,
    tool: 'claude-code',
    repoPath: '/test',
    startedAt: date.toISOString(),
    initialPrompt: prompt,
    slug: id,
    messages: [{ role: 'user', content: prompt, timestamp: date.toISOString() }],
    totalInputTokens: 5000,
    totalOutputTokens: 1000,
    filesChanged: files,
    modelUsage: [],
  };
}

function makeScore(id: string, score: number): SessionScore {
  return {
    sessionId: id,
    slug: id,
    baseScore: 100,
    deductions: [],
    finalScore: score,
    rank: 'B',
    rankLabel: 'Solid',
  };
}

const defaultQueryFn: QueryFn = async (_prompt) => ({
  success: true,
  data: { found: false, occurrences: [] },
});

describe('fileOverlap', () => {
  it('returns 0 when either array is empty', () => {
    expect(fileOverlap([], ['a.ts', 'b.ts'])).toBe(0);
    expect(fileOverlap(['a.ts', 'b.ts'], [])).toBe(0);
    expect(fileOverlap([], [])).toBe(0);
  });

  it('returns 1 when arrays are identical', () => {
    expect(fileOverlap(['a.ts', 'b.ts'], ['a.ts', 'b.ts'])).toBe(1);
  });

  it('returns ratio of intersection to min length', () => {
    // intersection: ['a.ts', 'b.ts'], min length: 2
    expect(fileOverlap(['a.ts', 'b.ts', 'c.ts'], ['a.ts', 'b.ts'])).toBe(1);
    // intersection: ['a.ts'], min length: 2
    expect(fileOverlap(['a.ts', 'b.ts'], ['a.ts', 'c.ts'])).toBe(0.5);
    // intersection: [], min length: 2
    expect(fileOverlap(['a.ts', 'b.ts'], ['c.ts', 'd.ts'])).toBe(0);
  });
});

describe('analyzeTrends', () => {
  it('returns empty results for fewer than 2 sessions', async () => {
    const session = makeSession('s1', 'fix bug', ['a.ts'], 5);
    const score = makeScore('s1', 85);
    const results = await analyzeTrends([session], [score], [], defaultQueryFn);
    expect(results).toHaveLength(0);
  });

  it('returns empty results for empty sessions array', async () => {
    const results = await analyzeTrends([], [], [], defaultQueryFn);
    expect(results).toHaveLength(0);
  });

  describe('degrading-efficiency', () => {
    it('flags when second half average score is 20%+ lower than first half', async () => {
      // First half (older): ~85-90, Second half (newer): ~45-50
      const sessions = [
        makeSession('s1', 'task 1', ['a.ts'], 30),
        makeSession('s2', 'task 2', ['b.ts'], 20),
        makeSession('s3', 'task 3', ['c.ts'], 10),
        makeSession('s4', 'task 4', ['d.ts'], 5),
      ];
      const scores = [
        makeScore('s1', 90),
        makeScore('s2', 85),
        makeScore('s3', 50),
        makeScore('s4', 45),
      ];

      const results = await analyzeTrends(sessions, scores, [], defaultQueryFn);
      const degrading = results.find((r) => r.id === 'degrading-efficiency');
      expect(degrading).toBeDefined();
      expect(degrading!.severity).toBe('warning');
      expect(degrading!.deduction).toBe(5);
      expect(degrading!.category).toBe('cross-session');
    });

    it('does not flag when score drop is less than 20%', async () => {
      const sessions = [
        makeSession('s1', 'task 1', ['a.ts'], 30),
        makeSession('s2', 'task 2', ['b.ts'], 20),
        makeSession('s3', 'task 3', ['c.ts'], 10),
        makeSession('s4', 'task 4', ['d.ts'], 5),
      ];
      const scores = [
        makeScore('s1', 85),
        makeScore('s2', 80),
        makeScore('s3', 75),
        makeScore('s4', 70),
      ];

      const results = await analyzeTrends(sessions, scores, [], defaultQueryFn);
      const degrading = results.find((r) => r.id === 'degrading-efficiency');
      expect(degrading).toBeUndefined();
    });

    it('does not run efficiency trend check with fewer than 4 sessions', async () => {
      const sessions = [
        makeSession('s1', 'task 1', ['a.ts'], 15),
        makeSession('s2', 'task 2', ['b.ts'], 5),
        makeSession('s3', 'task 3', ['c.ts'], 2),
      ];
      const scores = [
        makeScore('s1', 90),
        makeScore('s2', 50),
        makeScore('s3', 40),
      ];

      const results = await analyzeTrends(sessions, scores, [], defaultQueryFn);
      const degrading = results.find((r) => r.id === 'degrading-efficiency');
      expect(degrading).toBeUndefined();
    });
  });

  describe('improving-efficiency', () => {
    it('flags when second half average score is 20%+ higher than first half', async () => {
      // First half (older): ~50-55, Second half (newer): ~85-90
      const sessions = [
        makeSession('s1', 'task 1', ['a.ts'], 30),
        makeSession('s2', 'task 2', ['b.ts'], 20),
        makeSession('s3', 'task 3', ['c.ts'], 10),
        makeSession('s4', 'task 4', ['d.ts'], 5),
      ];
      const scores = [
        makeScore('s1', 55),
        makeScore('s2', 50),
        makeScore('s3', 90),
        makeScore('s4', 85),
      ];

      const results = await analyzeTrends(sessions, scores, [], defaultQueryFn);
      const improving = results.find((r) => r.id === 'improving-efficiency');
      expect(improving).toBeDefined();
      expect(improving!.severity).toBe('info');
      expect(improving!.deduction).toBe(0);
      expect(improving!.category).toBe('cross-session');
    });

    it('does not flag degrading when actually improving', async () => {
      const sessions = [
        makeSession('s1', 'task 1', ['a.ts'], 30),
        makeSession('s2', 'task 2', ['b.ts'], 20),
        makeSession('s3', 'task 3', ['c.ts'], 10),
        makeSession('s4', 'task 4', ['d.ts'], 5),
      ];
      const scores = [
        makeScore('s1', 55),
        makeScore('s2', 50),
        makeScore('s3', 90),
        makeScore('s4', 85),
      ];

      const results = await analyzeTrends(sessions, scores, [], defaultQueryFn);
      const degrading = results.find((r) => r.id === 'degrading-efficiency');
      expect(degrading).toBeUndefined();
    });
  });

  describe('config-drift', () => {
    it('flags when last 4 sessions average below 60', async () => {
      const sessions = [
        makeSession('s1', 'task 1', ['a.ts'], 30),
        makeSession('s2', 'task 2', ['b.ts'], 20),
        makeSession('s3', 'task 3', ['c.ts'], 10),
        makeSession('s4', 'task 4', ['d.ts'], 5),
      ];
      const scores = [
        makeScore('s1', 55),
        makeScore('s2', 50),
        makeScore('s3', 58),
        makeScore('s4', 52),
      ];

      const results = await analyzeTrends(sessions, scores, [], defaultQueryFn);
      const drift = results.find((r) => r.id === 'config-drift');
      expect(drift).toBeDefined();
      expect(drift!.severity).toBe('warning');
      expect(drift!.deduction).toBe(5);
      expect(drift!.category).toBe('cross-session');
    });

    it('does not flag config-drift when last 4 sessions average >= 60', async () => {
      const sessions = [
        makeSession('s1', 'task 1', ['a.ts'], 30),
        makeSession('s2', 'task 2', ['b.ts'], 20),
        makeSession('s3', 'task 3', ['c.ts'], 10),
        makeSession('s4', 'task 4', ['d.ts'], 5),
      ];
      const scores = [
        makeScore('s1', 65),
        makeScore('s2', 70),
        makeScore('s3', 75),
        makeScore('s4', 80),
      ];

      const results = await analyzeTrends(sessions, scores, [], defaultQueryFn);
      const drift = results.find((r) => r.id === 'config-drift');
      expect(drift).toBeUndefined();
    });

    it('does not run config-drift check with fewer than 4 sessions', async () => {
      const sessions = [
        makeSession('s1', 'task 1', ['a.ts'], 10),
        makeSession('s2', 'task 2', ['b.ts'], 5),
        makeSession('s3', 'task 3', ['c.ts'], 2),
      ];
      const scores = [
        makeScore('s1', 40),
        makeScore('s2', 35),
        makeScore('s3', 30),
      ];

      const results = await analyzeTrends(sessions, scores, [], defaultQueryFn);
      const drift = results.find((r) => r.id === 'config-drift');
      expect(drift).toBeUndefined();
    });
  });

  describe('duplicate-work', () => {
    it('flags when two sessions have >50% file overlap and LLM confirms duplicate work', async () => {
      const sessions = [
        makeSession('s1', 'add auth to user module', ['src/user.ts', 'src/auth.ts', 'src/utils.ts'], 10),
        makeSession('s2', 'implement user authentication', ['src/user.ts', 'src/auth.ts', 'src/helpers.ts'], 5),
      ];
      const scores = [makeScore('s1', 80), makeScore('s2', 75)];

      const queryFn: QueryFn = async (_prompt) => ({
        success: true,
        data: {
          found: true,
          occurrences: [
            {
              description: 'Both sessions implement user authentication',
              evidence: 'Session 1: add auth to user module, Session 2: implement user authentication',
            },
          ],
        },
      });

      const results = await analyzeTrends(sessions, scores, [], queryFn);
      const duplicate = results.find((r) => r.id === 'duplicate-work');
      expect(duplicate).toBeDefined();
      expect(duplicate!.severity).toBe('warning');
      expect(duplicate!.deduction).toBe(8);
      expect(duplicate!.category).toBe('cross-session');
    });

    it('does NOT flag duplicate-work when file overlap is less than 50%', async () => {
      const sessions = [
        makeSession('s1', 'task 1', ['a.ts', 'b.ts', 'c.ts', 'd.ts'], 10),
        makeSession('s2', 'task 2', ['a.ts', 'e.ts', 'f.ts', 'g.ts'], 5),
      ];
      const scores = [makeScore('s1', 80), makeScore('s2', 75)];

      // Even if LLM would say true, pre-filter should stop it
      const queryFn: QueryFn = async (_prompt) => ({
        success: true,
        data: {
          found: true,
          occurrences: [{ description: 'Duplicate work', evidence: 'evidence' }],
        },
      });

      const results = await analyzeTrends(sessions, scores, [], queryFn);
      const duplicate = results.find((r) => r.id === 'duplicate-work');
      expect(duplicate).toBeUndefined();
    });

    it('does not flag when LLM says no duplicate work despite high overlap', async () => {
      const sessions = [
        makeSession('s1', 'refactor auth', ['src/auth.ts', 'src/user.ts'], 10),
        makeSession('s2', 'fix auth bug', ['src/auth.ts', 'src/user.ts'], 5),
      ];
      const scores = [makeScore('s1', 80), makeScore('s2', 75)];

      const results = await analyzeTrends(sessions, scores, [], defaultQueryFn);
      const duplicate = results.find((r) => r.id === 'duplicate-work');
      expect(duplicate).toBeUndefined();
    });

    it('does not flag when sessions have no files changed', async () => {
      const sessions = [
        makeSession('s1', 'task 1', [], 10),
        makeSession('s2', 'task 2', [], 5),
      ];
      const scores = [makeScore('s1', 80), makeScore('s2', 75)];

      const queryFn: QueryFn = async (_prompt) => ({
        success: true,
        data: {
          found: true,
          occurrences: [{ description: 'Duplicate work', evidence: 'evidence' }],
        },
      });

      const results = await analyzeTrends(sessions, scores, [], queryFn);
      const duplicate = results.find((r) => r.id === 'duplicate-work');
      expect(duplicate).toBeUndefined();
    });
  });

  describe('recurring-correction', () => {
    it('flags when 3+ correction-spiral checks exist and LLM confirms same topic', async () => {
      const correctionChecks: CheckResult[] = [
        {
          id: 'correction-spiral',
          category: 'conversation',
          severity: 'error',
          title: 'Correction Spiral Detected',
          description: 'User repeatedly corrected the AI about TypeScript types',
          deduction: 10,
          autoFixable: false,
          evidence: ['User corrected: use proper TypeScript types'],
        },
        {
          id: 'correction-spiral',
          category: 'conversation',
          severity: 'error',
          title: 'Correction Spiral Detected',
          description: 'User kept reminding AI to avoid using any type',
          deduction: 10,
          autoFixable: false,
          evidence: ['User corrected: no any types allowed'],
        },
        {
          id: 'correction-spiral',
          category: 'conversation',
          severity: 'error',
          title: 'Correction Spiral Detected',
          description: 'AI kept generating TypeScript with implicit any',
          deduction: 10,
          autoFixable: false,
          evidence: ['AI used any type multiple times'],
        },
      ];

      const queryFn: QueryFn = async (_prompt) => ({
        success: true,
        data: {
          found: true,
          occurrences: [
            {
              description: 'All corrections are about TypeScript type safety',
              evidence: 'Multiple sessions show the same issue with any types',
            },
          ],
        },
      });

      const sessions = [
        makeSession('s1', 'task 1', ['a.ts'], 15),
        makeSession('s2', 'task 2', ['b.ts'], 10),
        makeSession('s3', 'task 3', ['c.ts'], 5),
      ];
      const scores = [makeScore('s1', 80), makeScore('s2', 75), makeScore('s3', 70)];

      const results = await analyzeTrends(sessions, scores, correctionChecks, queryFn);
      const recurring = results.find((r) => r.id === 'recurring-correction');
      expect(recurring).toBeDefined();
      expect(recurring!.severity).toBe('error');
      expect(recurring!.deduction).toBe(10);
      expect(recurring!.category).toBe('cross-session');
    });

    it('does not flag when fewer than 3 correction-spiral checks exist', async () => {
      const correctionChecks: CheckResult[] = [
        {
          id: 'correction-spiral',
          category: 'conversation',
          severity: 'error',
          title: 'Correction Spiral Detected',
          description: 'Some correction',
          deduction: 10,
          autoFixable: false,
        },
        {
          id: 'correction-spiral',
          category: 'conversation',
          severity: 'error',
          title: 'Correction Spiral Detected',
          description: 'Another correction',
          deduction: 10,
          autoFixable: false,
        },
      ];

      const queryFn: QueryFn = async (_prompt) => ({
        success: true,
        data: {
          found: true,
          occurrences: [{ description: 'Same topic', evidence: 'evidence' }],
        },
      });

      const sessions = [
        makeSession('s1', 'task 1', ['a.ts'], 10),
        makeSession('s2', 'task 2', ['b.ts'], 5),
      ];
      const scores = [makeScore('s1', 80), makeScore('s2', 75)];

      const results = await analyzeTrends(sessions, scores, correctionChecks, queryFn);
      const recurring = results.find((r) => r.id === 'recurring-correction');
      expect(recurring).toBeUndefined();
    });

    it('does not flag when LLM says corrections are not about the same topic', async () => {
      const correctionChecks: CheckResult[] = [
        {
          id: 'correction-spiral',
          category: 'conversation',
          severity: 'error',
          title: 'Correction Spiral Detected',
          description: 'Correction about types',
          deduction: 10,
          autoFixable: false,
        },
        {
          id: 'correction-spiral',
          category: 'conversation',
          severity: 'error',
          title: 'Correction Spiral Detected',
          description: 'Correction about file structure',
          deduction: 10,
          autoFixable: false,
        },
        {
          id: 'correction-spiral',
          category: 'conversation',
          severity: 'error',
          title: 'Correction Spiral Detected',
          description: 'Correction about naming conventions',
          deduction: 10,
          autoFixable: false,
        },
      ];

      const sessions = [
        makeSession('s1', 'task 1', ['a.ts'], 15),
        makeSession('s2', 'task 2', ['b.ts'], 10),
        makeSession('s3', 'task 3', ['c.ts'], 5),
      ];
      const scores = [makeScore('s1', 80), makeScore('s2', 75), makeScore('s3', 70)];

      const results = await analyzeTrends(sessions, scores, correctionChecks, defaultQueryFn);
      const recurring = results.find((r) => r.id === 'recurring-correction');
      expect(recurring).toBeUndefined();
    });

    it('ignores non-correction-spiral checks when counting', async () => {
      const mixedChecks: CheckResult[] = [
        {
          id: 'correction-spiral',
          category: 'conversation',
          severity: 'error',
          title: 'Correction Spiral',
          description: 'Correction 1',
          deduction: 10,
          autoFixable: false,
        },
        {
          id: 'test-failure-loops',
          category: 'conversation',
          severity: 'error',
          title: 'Test Failure Loop',
          description: 'Other check',
          deduction: 10,
          autoFixable: false,
        },
        {
          id: 'test-failure-loops',
          category: 'conversation',
          severity: 'error',
          title: 'Test Failure Loop',
          description: 'Other check again',
          deduction: 10,
          autoFixable: false,
        },
      ];

      const queryFn: QueryFn = async (_prompt) => ({
        success: true,
        data: {
          found: true,
          occurrences: [{ description: 'Same topic', evidence: 'evidence' }],
        },
      });

      const sessions = [
        makeSession('s1', 'task 1', ['a.ts'], 10),
        makeSession('s2', 'task 2', ['b.ts'], 5),
      ];
      const scores = [makeScore('s1', 80), makeScore('s2', 75)];

      const results = await analyzeTrends(sessions, scores, mixedChecks, queryFn);
      const recurring = results.find((r) => r.id === 'recurring-correction');
      expect(recurring).toBeUndefined();
    });
  });
});
