import { describe, it, expect } from 'vitest';
import {
  NormalizedMessageSchema,
  ModelUsageSchema,
  NormalizedSessionSchema,
  CheckResultSchema,
  SessionScoreSchema,
  RepoHealthSchema,
  LLMCheckResponseSchema,
  ClaudeCodeUserEventSchema,
  ClaudeCodeAssistantEventSchema,
} from '../src/schemas/index.js';

describe('NormalizedMessageSchema', () => {
  it('validates a user message', () => {
    const msg = {
      role: 'user',
      content: 'Add rate limiting',
      timestamp: '2026-03-30T10:00:00Z',
    };
    const result = NormalizedMessageSchema.safeParse(msg);
    expect(result.success).toBe(true);
  });

  it('validates an assistant message with tokens and tool calls', () => {
    const msg = {
      role: 'assistant',
      content: 'I will add rate limiting.',
      timestamp: '2026-03-30T10:00:01Z',
      model: 'claude-sonnet-4-6',
      tokensIn: 1500,
      tokensOut: 200,
      toolCalls: [{ name: 'Edit', input: { file: 'src/app.ts' } }],
    };
    const result = NormalizedMessageSchema.safeParse(msg);
    expect(result.success).toBe(true);
  });

  it('rejects invalid role', () => {
    const msg = { role: 'system', content: 'hello', timestamp: '2026-03-30T10:00:00Z' };
    const result = NormalizedMessageSchema.safeParse(msg);
    expect(result.success).toBe(false);
  });
});

describe('NormalizedSessionSchema', () => {
  it('validates a minimal session', () => {
    const session = {
      id: 'abc-123', tool: 'claude-code', repoPath: '/Users/test/project',
      startedAt: '2026-03-30T10:00:00Z', initialPrompt: 'Add rate limiting',
      slug: 'add-rate-limiting',
      messages: [{ role: 'user', content: 'Add rate limiting', timestamp: '2026-03-30T10:00:00Z' }],
      totalInputTokens: 1000, totalOutputTokens: 500,
      filesChanged: ['src/app.ts'],
      modelUsage: [{ model: 'claude-sonnet-4-6', messageCount: 1, totalInputTokens: 1000, totalOutputTokens: 500 }],
    };
    const result = NormalizedSessionSchema.safeParse(session);
    expect(result.success).toBe(true);
  });
});

describe('CheckResultSchema', () => {
  it('validates a check result', () => {
    const check = {
      id: 'empty-claude-md', category: 'config', severity: 'error',
      title: 'No CLAUDE.md found', description: 'No CLAUDE.md found at repo root',
      suggestion: 'Create a CLAUDE.md with project context',
      deduction: 15, autoFixable: true,
    };
    const result = CheckResultSchema.safeParse(check);
    expect(result.success).toBe(true);
  });
});

describe('SessionScoreSchema', () => {
  it('validates a session score', () => {
    const score = {
      sessionId: 'abc-123', slug: 'add-rate-limiting', baseScore: 100,
      deductions: [{ checkId: 'correction-spiral', points: 10, reason: '3 corrections about middleware' }],
      finalScore: 90, rank: 'A', rankLabel: 'Clean',
    };
    const result = SessionScoreSchema.safeParse(score);
    expect(result.success).toBe(true);
  });
});

describe('LLMCheckResponseSchema', () => {
  it('validates an LLM response with findings', () => {
    const resp = {
      found: true,
      occurrences: [{ description: 'Correction about middleware ordering', evidence: 'User said: no, middleware goes before auth' }],
    };
    const result = LLMCheckResponseSchema.safeParse(resp);
    expect(result.success).toBe(true);
  });

  it('validates an LLM response with no findings', () => {
    const resp = { found: false, occurrences: [] };
    const result = LLMCheckResponseSchema.safeParse(resp);
    expect(result.success).toBe(true);
  });
});

describe('ClaudeCodeUserEventSchema', () => {
  it('validates a user event from JSONL', () => {
    const event = {
      type: 'user', sessionId: 'sess-123', uuid: 'msg-001', parentUuid: null,
      timestamp: '2026-03-30T10:00:00Z',
      message: { role: 'user', content: [{ type: 'text', text: 'Add rate limiting' }] },
      version: '2.1.49', cwd: '/Users/test/project', slug: 'add-rate-limiting',
    };
    const result = ClaudeCodeUserEventSchema.safeParse(event);
    expect(result.success).toBe(true);
  });
});

describe('ClaudeCodeAssistantEventSchema', () => {
  it('validates an assistant event from JSONL', () => {
    const event = {
      type: 'assistant', sessionId: 'sess-123', uuid: 'msg-002', parentUuid: 'msg-001',
      timestamp: '2026-03-30T10:00:01Z',
      message: {
        model: 'claude-sonnet-4-6', role: 'assistant',
        content: [{ type: 'text', text: 'I will add rate limiting.' }],
        usage: { input_tokens: 1500, output_tokens: 200, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
      },
    };
    const result = ClaudeCodeAssistantEventSchema.safeParse(event);
    expect(result.success).toBe(true);
  });
});
