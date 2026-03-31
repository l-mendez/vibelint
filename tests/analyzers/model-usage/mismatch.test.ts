import { describe, it, expect } from 'vitest';
import { analyzeModelMismatch, getPrimaryModel, isOpus, isHaiku } from '../../../src/analyzers/model-usage/mismatch.js';
import type { NormalizedSession } from '../../../src/schemas/index.js';

function makeSession(overrides: Partial<NormalizedSession>): NormalizedSession {
  return {
    id: 'sess-test',
    tool: 'claude-code',
    repoPath: '/test',
    startedAt: '2026-03-28T10:00:00Z',
    initialPrompt: 'Test task',
    slug: 'test-task',
    messages: [],
    totalInputTokens: 0,
    totalOutputTokens: 0,
    filesChanged: [],
    modelUsage: [],
    ...overrides,
  };
}

describe('isOpus / isHaiku', () => {
  it('isOpus returns true for model strings containing opus', () => {
    expect(isOpus('claude-opus-4-6')).toBe(true);
    expect(isOpus('claude-opus-3-5')).toBe(true);
    expect(isOpus('claude-haiku-3-5')).toBe(false);
    expect(isOpus('claude-sonnet-4')).toBe(false);
  });

  it('isHaiku returns true for model strings containing haiku', () => {
    expect(isHaiku('claude-haiku-3-5')).toBe(true);
    expect(isHaiku('claude-haiku-3')).toBe(true);
    expect(isHaiku('claude-opus-4-6')).toBe(false);
    expect(isHaiku('claude-sonnet-4')).toBe(false);
  });
});

describe('getPrimaryModel', () => {
  it('returns null when modelUsage is empty', () => {
    const session = makeSession({ modelUsage: [] });
    expect(getPrimaryModel(session)).toBeNull();
  });

  it('returns the model with the highest messageCount', () => {
    const session = makeSession({
      modelUsage: [
        { model: 'claude-haiku-3-5', messageCount: 2, totalInputTokens: 100, totalOutputTokens: 50 },
        { model: 'claude-opus-4-6', messageCount: 10, totalInputTokens: 5000, totalOutputTokens: 1000 },
      ],
    });
    const primary = getPrimaryModel(session);
    expect(primary?.model).toBe('claude-opus-4-6');
  });
});

describe('analyzeModelMismatch', () => {
  it('flags overpowered-model: opus + 2 messages + 1 file changed', () => {
    const session = makeSession({
      messages: [
        { role: 'user', content: 'Fix typo', timestamp: '2026-03-28T10:00:00Z' },
        { role: 'assistant', content: 'Fixed.', timestamp: '2026-03-28T10:00:05Z', model: 'claude-opus-4-6' },
      ],
      filesChanged: ['src/app.ts'],
      modelUsage: [
        { model: 'claude-opus-4-6', messageCount: 1, totalInputTokens: 500, totalOutputTokens: 50 },
      ],
    });
    const results = analyzeModelMismatch(session);
    const ids = results.map((r) => r.id);
    expect(ids).toContain('overpowered-model');
    const check = results.find((r) => r.id === 'overpowered-model')!;
    expect(check.category).toBe('model-usage');
    expect(check.severity).toBe('warning');
    expect(check.deduction).toBe(5);
  });

  it('does NOT flag overpowered-model: opus + 20 messages + 5 files', () => {
    const messages = Array.from({ length: 20 }, (_, i) => ({
      role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content: `Message ${i}`,
      timestamp: '2026-03-28T10:00:00Z',
    }));
    const session = makeSession({
      messages,
      filesChanged: ['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts'],
      modelUsage: [
        { model: 'claude-opus-4-6', messageCount: 10, totalInputTokens: 50000, totalOutputTokens: 10000 },
      ],
    });
    const results = analyzeModelMismatch(session);
    const ids = results.map((r) => r.id);
    expect(ids).not.toContain('overpowered-model');
  });

  it('flags underpowered-model: haiku + 16 messages', () => {
    const messages = Array.from({ length: 16 }, (_, i) => ({
      role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content: `Message ${i}`,
      timestamp: '2026-03-28T10:00:00Z',
    }));
    const session = makeSession({
      messages,
      filesChanged: ['src/app.ts'],
      modelUsage: [
        { model: 'claude-haiku-3-5', messageCount: 8, totalInputTokens: 10000, totalOutputTokens: 5000 },
      ],
    });
    const results = analyzeModelMismatch(session);
    const ids = results.map((r) => r.id);
    expect(ids).toContain('underpowered-model');
    const check = results.find((r) => r.id === 'underpowered-model')!;
    expect(check.category).toBe('model-usage');
    expect(check.severity).toBe('error');
    expect(check.deduction).toBe(8);
  });

  it('does NOT flag underpowered-model: haiku + 4 messages', () => {
    const messages = Array.from({ length: 4 }, (_, i) => ({
      role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content: `Message ${i}`,
      timestamp: '2026-03-28T10:00:00Z',
    }));
    const session = makeSession({
      messages,
      filesChanged: ['src/app.ts'],
      modelUsage: [
        { model: 'claude-haiku-3-5', messageCount: 2, totalInputTokens: 1000, totalOutputTokens: 500 },
      ],
    });
    const results = analyzeModelMismatch(session);
    const ids = results.map((r) => r.id);
    expect(ids).not.toContain('underpowered-model');
  });

  it('flags effort-level-mismatch: opus + high token ratio + 2 messages + 1 file', () => {
    const session = makeSession({
      messages: [
        { role: 'user', content: 'Quick fix', timestamp: '2026-03-28T10:00:00Z' },
        { role: 'assistant', content: 'Done.', timestamp: '2026-03-28T10:00:05Z', model: 'claude-opus-4-6' },
      ],
      filesChanged: ['src/app.ts'],
      modelUsage: [
        {
          model: 'claude-opus-4-6',
          messageCount: 1,
          totalInputTokens: 50000, // ratio = 50000/1000 = 50, > 30
          totalOutputTokens: 1000,
        },
      ],
    });
    const results = analyzeModelMismatch(session);
    const ids = results.map((r) => r.id);
    expect(ids).toContain('effort-level-mismatch');
    const check = results.find((r) => r.id === 'effort-level-mismatch')!;
    expect(check.category).toBe('model-usage');
    expect(check.severity).toBe('warning');
    expect(check.deduction).toBe(3);
  });

  it('does NOT flag effort-level-mismatch when ratio is <= 30', () => {
    const session = makeSession({
      messages: [
        { role: 'user', content: 'Quick fix', timestamp: '2026-03-28T10:00:00Z' },
        { role: 'assistant', content: 'Done.', timestamp: '2026-03-28T10:00:05Z', model: 'claude-opus-4-6' },
      ],
      filesChanged: ['src/app.ts'],
      modelUsage: [
        {
          model: 'claude-opus-4-6',
          messageCount: 1,
          totalInputTokens: 5000,  // ratio = 5000/1000 = 5, <= 30
          totalOutputTokens: 1000,
        },
      ],
    });
    const results = analyzeModelMismatch(session);
    const ids = results.map((r) => r.id);
    expect(ids).not.toContain('effort-level-mismatch');
  });

  it('returns empty array when modelUsage is empty', () => {
    const session = makeSession({ modelUsage: [] });
    const results = analyzeModelMismatch(session);
    expect(results).toHaveLength(0);
  });
});
