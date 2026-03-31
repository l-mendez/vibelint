import { describe, it, expect } from 'vitest';
import {
  getRepoRoot,
  getRepoName,
  getTrackedFiles,
  getFileLastModified,
} from '../../src/utils/git.js';

const cwd = '/Users/lolo/Documents/code/vibelint';

describe('getRepoRoot', () => {
  it('returns the repo root containing vibelint', async () => {
    const root = await getRepoRoot(cwd);
    expect(root).not.toBeNull();
    expect(root).toContain('vibelint');
  });

  it('returns null for a non-git directory', async () => {
    const root = await getRepoRoot('/tmp');
    expect(root).toBeNull();
  });
});

describe('getRepoName', () => {
  it('extracts the basename from a path', () => {
    expect(getRepoName('/Users/test/my-app')).toBe('my-app');
  });

  it('handles trailing slash', () => {
    expect(getRepoName('/Users/test/my-app/')).toBe('my-app');
  });
});

describe('getTrackedFiles', () => {
  it('includes package.json in tracked files', async () => {
    const files = await getTrackedFiles(cwd);
    expect(files).toContain('package.json');
  });

  it('returns an array of strings', async () => {
    const files = await getTrackedFiles(cwd);
    expect(Array.isArray(files)).toBe(true);
    expect(files.length).toBeGreaterThan(0);
  });
});

describe('getFileLastModified', () => {
  it('returns a Date for a tracked file', async () => {
    const date = await getFileLastModified('package.json', cwd);
    expect(date).not.toBeNull();
    expect(date instanceof Date).toBe(true);
  });

  it('returns null for a nonexistent file', async () => {
    const date = await getFileLastModified('nonexistent-file.xyz', cwd);
    expect(date).toBeNull();
  });
});
