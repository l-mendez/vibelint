import { describe, it, expect } from 'vitest';
import { parseSessionFile, parseJsonlLine } from '../../src/parsers/claude-code.js';
import path from 'node:path';

const FIXTURE_DIR = path.resolve('tests/fixtures');

describe('parseJsonlLine', () => {
  it('parses a user event line', () => {
    const line = '{"type":"user","sessionId":"s1","uuid":"m1","parentUuid":null,"timestamp":"2026-03-28T10:00:00.000Z","message":{"role":"user","content":[{"type":"text","text":"hello"}]}}';
    const result = parseJsonlLine(line);
    expect(result).not.toBeNull();
    expect(result!.type).toBe('user');
  });

  it('parses an assistant event line', () => {
    const line = '{"type":"assistant","sessionId":"s1","uuid":"m2","parentUuid":"m1","timestamp":"2026-03-28T10:00:01.000Z","message":{"model":"claude-sonnet-4-6","role":"assistant","content":[{"type":"text","text":"hi"}],"usage":{"input_tokens":100,"output_tokens":50}}}';
    const result = parseJsonlLine(line);
    expect(result).not.toBeNull();
    expect(result!.type).toBe('assistant');
  });

  it('returns null for invalid JSON', () => {
    expect(parseJsonlLine('not json')).toBeNull();
  });

  it('returns null for unknown event type', () => {
    expect(parseJsonlLine('{"type":"unknown","data":123}')).toBeNull();
  });
});

describe('parseSessionFile', () => {
  it('parses the short fixture into a NormalizedSession', async () => {
    const session = await parseSessionFile(path.join(FIXTURE_DIR, 'sample-session-short.jsonl'));
    expect(session).not.toBeNull();
    expect(session!.id).toBe('sess-short-001');
    expect(session!.tool).toBe('claude-code');
    expect(session!.slug).toBe('add-health-check');
    expect(session!.initialPrompt).toBe('Add a health check endpoint to the Express app');
    expect(session!.messages.length).toBe(3); // 1 user + 2 assistant
    expect(session!.messages[0].role).toBe('user');
    expect(session!.messages[1].role).toBe('assistant');
    expect(session!.totalInputTokens).toBeGreaterThan(0);
    expect(session!.totalOutputTokens).toBeGreaterThan(0);
  });

  it('parses the full fixture with tool calls', async () => {
    const session = await parseSessionFile(path.join(FIXTURE_DIR, 'sample-session.jsonl'));
    expect(session).not.toBeNull();
    expect(session!.id).toBe('sess-full-001');
    expect(session!.slug).toBe('add-rate-limiting');
    expect(session!.messages.length).toBeGreaterThan(5);
    const assistantMsgs = session!.messages.filter(m => m.role === 'assistant');
    const withToolCalls = assistantMsgs.filter(m => m.toolCalls && m.toolCalls.length > 0);
    expect(withToolCalls.length).toBeGreaterThan(0);
  });

  it('extracts model usage summary', async () => {
    const session = await parseSessionFile(path.join(FIXTURE_DIR, 'sample-session.jsonl'));
    expect(session!.modelUsage.length).toBeGreaterThan(0);
    expect(session!.modelUsage[0].model).toBe('claude-opus-4-6');
    expect(session!.modelUsage[0].messageCount).toBeGreaterThan(0);
  });

  it('returns null for nonexistent file', async () => {
    const session = await parseSessionFile('/nonexistent/file.jsonl');
    expect(session).toBeNull();
  });
});
