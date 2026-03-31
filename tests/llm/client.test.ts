import { describe, it, expect } from 'vitest';
import { buildClaudeCommand, parseLLMResponse } from '../../src/llm/client.js';
import { LLMCheckResponseSchema } from '../../src/schemas/index.js';

describe('buildClaudeCommand', () => {
  it('builds correct args array', () => {
    const prompt = 'Analyze this session for inefficiencies.';
    const args = buildClaudeCommand(prompt);
    expect(args).toEqual([
      '-p',
      '--output-format',
      'json',
      '--no-session-persistence',
      prompt,
    ]);
  });
});

describe('parseLLMResponse', () => {
  it('parses valid JSON with {result: JSON.stringify({...})} wrapper', () => {
    const inner = { found: true, occurrences: [{ description: 'test', evidence: 'line 1' }] };
    const raw = JSON.stringify({ result: JSON.stringify(inner) });
    const result = parseLLMResponse(raw, LLMCheckResponseSchema);
    expect(result).not.toBeNull();
    expect(result?.found).toBe(true);
    expect(result?.occurrences).toHaveLength(1);
    expect(result?.occurrences[0].description).toBe('test');
  });

  it('parses direct JSON {found: false, occurrences: []}', () => {
    const raw = JSON.stringify({ found: false, occurrences: [] });
    const result = parseLLMResponse(raw, LLMCheckResponseSchema);
    expect(result).not.toBeNull();
    expect(result?.found).toBe(false);
    expect(result?.occurrences).toHaveLength(0);
  });

  it('returns null for invalid JSON', () => {
    const raw = 'this is not json at all }{garbage';
    const result = parseLLMResponse(raw, LLMCheckResponseSchema);
    expect(result).toBeNull();
  });

  it('returns null for schema mismatch', () => {
    // Valid JSON but missing required fields
    const raw = JSON.stringify({ unexpectedField: 123, anotherField: 'hello' });
    const result = parseLLMResponse(raw, LLMCheckResponseSchema);
    expect(result).toBeNull();
  });
});
