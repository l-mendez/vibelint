import { describe, it, expect } from 'vitest';
import { buildEfficiencyPrompts, analyzeEfficiency } from '../../../src/analyzers/conversation/efficiency.js';
import type { QueryFn } from '../../../src/analyzers/conversation/efficiency.js';
import type { NormalizedSession } from '../../../src/schemas/index.js';

const mockSession: NormalizedSession = {
  id: 'sess-001',
  tool: 'claude-code',
  repoPath: '/test',
  startedAt: '2026-03-28T10:00:00Z',
  initialPrompt: 'Add rate limiting',
  slug: 'add-rate-limiting',
  messages: [
    { role: 'user', content: 'Add rate limiting', timestamp: '2026-03-28T10:00:00Z' },
    {
      role: 'assistant',
      content: 'Adding it.',
      timestamp: '2026-03-28T10:00:05Z',
      model: 'claude-opus-4-6',
      tokensIn: 1500,
      tokensOut: 200,
      toolCalls: [{ name: 'Edit', input: { file: 'src/app.ts' } }],
    },
    { role: 'user', content: 'No, before auth', timestamp: '2026-03-28T10:01:00Z' },
    {
      role: 'assistant',
      content: 'Moving it.',
      timestamp: '2026-03-28T10:01:05Z',
      model: 'claude-opus-4-6',
      tokensIn: 2000,
      tokensOut: 300,
    },
  ],
  totalInputTokens: 3500,
  totalOutputTokens: 500,
  filesChanged: ['src/app.ts'],
  modelUsage: [
    {
      model: 'claude-opus-4-6',
      messageCount: 2,
      totalInputTokens: 3500,
      totalOutputTokens: 500,
    },
  ],
};

describe('buildEfficiencyPrompts', () => {
  it('returns prompts for all 5 check IDs', () => {
    const prompts = buildEfficiencyPrompts(mockSession);
    const keys = Object.keys(prompts);
    expect(keys).toContain('correction-spiral');
    expect(keys).toContain('test-failure-loops');
    expect(keys).toContain('token-bonfire');
    expect(keys).toContain('abandoned-session');
    expect(keys).toContain('redundant-file-reads');
    expect(keys).toHaveLength(5);
  });
});

describe('analyzeEfficiency', () => {
  it('returns empty results when queryFn reports found: false', async () => {
    const mockQueryFn: QueryFn = async (_prompt) => ({
      success: true,
      data: { found: false, occurrences: [] },
    });

    const results = await analyzeEfficiency(mockSession, mockQueryFn);
    expect(results).toHaveLength(0);
  });

  it('creates CheckResult entries with correct category/severity/deduction when findings are returned', async () => {
    // Make the mock return found: true only for correction-spiral
    const mockQueryFn: QueryFn = async (prompt) => {
      if (prompt.includes('correction-spiral')) {
        return {
          success: true,
          data: {
            found: true,
            occurrences: [
              {
                description: 'User corrected AI 3 times about same issue',
                evidence: 'No, before auth (message 3)',
              },
            ],
          },
        };
      }
      return { success: true, data: { found: false, occurrences: [] } };
    };

    const results = await analyzeEfficiency(mockSession, mockQueryFn);
    expect(results).toHaveLength(1);
    const result = results[0];
    expect(result.id).toBe('correction-spiral');
    expect(result.category).toBe('conversation');
    expect(result.severity).toBe('error');
    expect(result.deduction).toBe(10);
    expect(result.autoFixable).toBe(false);
    expect(result.evidence).toBeDefined();
    expect(result.evidence!.length).toBeGreaterThan(0);
  });

  it('returns multiple CheckResults when multiple checks find issues', async () => {
    const mockQueryFn: QueryFn = async (_prompt) => ({
      success: true,
      data: {
        found: true,
        occurrences: [{ description: 'Issue found', evidence: 'evidence text' }],
      },
    });

    const results = await analyzeEfficiency(mockSession, mockQueryFn);
    expect(results).toHaveLength(5);
    const ids = results.map((r) => r.id);
    expect(ids).toContain('correction-spiral');
    expect(ids).toContain('test-failure-loops');
    expect(ids).toContain('token-bonfire');
    expect(ids).toContain('abandoned-session');
    expect(ids).toContain('redundant-file-reads');
  });

  it('handles failed queryFn responses gracefully', async () => {
    const mockQueryFn: QueryFn = async (_prompt) => ({
      success: false,
      data: null,
      error: 'LLM unavailable',
    });

    const results = await analyzeEfficiency(mockSession, mockQueryFn);
    expect(results).toHaveLength(0);
  });
});
