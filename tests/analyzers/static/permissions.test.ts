import { describe, it, expect } from 'vitest';
import { runPermissionsCheck } from '../../../src/analyzers/static/permissions.js';
import type { PermissionsInput } from '../../../src/analyzers/static/permissions.js';

describe('runPermissionsCheck', () => {
  // --- permissions-too-broad ---

  it('flags permissions-too-broad when Bash(*) is in the allow list', async () => {
    const input: PermissionsInput = {
      settings: {
        permissions: {
          allow: ['Bash(*)'],
          deny: [],
        },
      },
      progressEventCount: 5,
    };
    const results = await runPermissionsCheck(input);
    const ids = results.map((r) => r.id);
    expect(ids).toContain('permissions-too-broad');
  });

  it('flags permissions-too-broad when Write(*) is in the allow list', async () => {
    const input: PermissionsInput = {
      settings: {
        permissions: {
          allow: ['Write(*)'],
          deny: [],
        },
      },
      progressEventCount: 5,
    };
    const results = await runPermissionsCheck(input);
    const ids = results.map((r) => r.id);
    expect(ids).toContain('permissions-too-broad');
  });

  it('flags permissions-too-broad when both Bash(*) and Write(*) are present', async () => {
    const input: PermissionsInput = {
      settings: {
        permissions: {
          allow: ['Bash(*)', 'Write(*)'],
          deny: [],
        },
      },
      progressEventCount: 0,
    };
    const results = await runPermissionsCheck(input);
    const check = results.find((r) => r.id === 'permissions-too-broad');
    expect(check).toBeDefined();
    expect(check?.evidence).toHaveLength(2);
  });

  it('does NOT flag permissions-too-broad with restricted permissions like Bash(git:*)', async () => {
    const input: PermissionsInput = {
      settings: {
        permissions: {
          allow: ['Bash(git:*)', 'Read(*)'],
          deny: [],
        },
      },
      progressEventCount: 5,
    };
    const results = await runPermissionsCheck(input);
    const ids = results.map((r) => r.id);
    expect(ids).not.toContain('permissions-too-broad');
  });

  it('does NOT flag permissions-too-broad with empty allow list', async () => {
    const input: PermissionsInput = {
      settings: {
        permissions: {
          allow: [],
          deny: ['Bash(rm:*)'],
        },
      },
      progressEventCount: 5,
    };
    const results = await runPermissionsCheck(input);
    const ids = results.map((r) => r.id);
    expect(ids).not.toContain('permissions-too-broad');
  });

  // --- null settings ---

  it('returns empty array when settings is null', async () => {
    const input: PermissionsInput = {
      settings: null,
      progressEventCount: 100,
    };
    const results = await runPermissionsCheck(input);
    expect(results).toHaveLength(0);
  });

  it('returns empty array when settings has no permissions field', async () => {
    const input: PermissionsInput = {
      settings: {},
      progressEventCount: 50,
    };
    const results = await runPermissionsCheck(input);
    const ids = results.map((r) => r.id);
    expect(ids).not.toContain('permissions-too-broad');
  });

  // --- permissions-too-narrow ---

  it('flags permissions-too-narrow when deny > 2 and progressEventCount > 20', async () => {
    const input: PermissionsInput = {
      settings: {
        permissions: {
          allow: ['Read(*)'],
          deny: ['Bash(*)', 'Write(*)', 'Edit(*)'],
        },
      },
      progressEventCount: 25,
    };
    const results = await runPermissionsCheck(input);
    const ids = results.map((r) => r.id);
    expect(ids).toContain('permissions-too-narrow');
  });

  it('flags permissions-too-narrow when allow is empty, deny > 0, and progressEventCount > 20', async () => {
    const input: PermissionsInput = {
      settings: {
        permissions: {
          allow: [],
          deny: ['Bash(rm:*)'],
        },
      },
      progressEventCount: 30,
    };
    const results = await runPermissionsCheck(input);
    const ids = results.map((r) => r.id);
    expect(ids).toContain('permissions-too-narrow');
  });

  it('does NOT flag permissions-too-narrow when progressEventCount is low', async () => {
    const input: PermissionsInput = {
      settings: {
        permissions: {
          allow: [],
          deny: ['Bash(*)', 'Write(*)', 'Edit(*)'],
        },
      },
      progressEventCount: 5,
    };
    const results = await runPermissionsCheck(input);
    const ids = results.map((r) => r.id);
    expect(ids).not.toContain('permissions-too-narrow');
  });

  it('permissions-too-narrow has deduction of 0', async () => {
    const input: PermissionsInput = {
      settings: {
        permissions: {
          allow: [],
          deny: ['Bash(*)', 'Write(*)', 'Edit(*)'],
        },
      },
      progressEventCount: 25,
    };
    const results = await runPermissionsCheck(input);
    const check = results.find((r) => r.id === 'permissions-too-narrow');
    expect(check?.deduction).toBe(0);
    expect(check?.severity).toBe('info');
  });
});
