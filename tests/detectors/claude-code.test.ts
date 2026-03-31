import { describe, it, expect } from 'vitest';
import { detectClaudeCode, findProjectSessions, encodeProjectPath } from '../../src/detectors/claude-code.js';

describe('encodeProjectPath', () => {
  it('encodes a project path to Claude Code directory format', () => {
    expect(encodeProjectPath('/Users/test/my-app')).toBe('-Users-test-my-app');
  });
  it('handles trailing slashes', () => {
    expect(encodeProjectPath('/Users/test/my-app/')).toBe('-Users-test-my-app');
  });
});

describe('detectClaudeCode', () => {
  it('returns detection result with expected shape', async () => {
    const result = await detectClaudeCode();
    expect(result).toHaveProperty('installed');
    expect(result).toHaveProperty('authenticated');
    expect(result).toHaveProperty('claudeDir');
    expect(typeof result.installed).toBe('boolean');
  });
});

describe('findProjectSessions', () => {
  it('returns an array (may be empty if no sessions)', async () => {
    const sessions = await findProjectSessions('/nonexistent/path');
    expect(Array.isArray(sessions)).toBe(true);
  });
});
