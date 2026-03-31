import { describe, it, expect } from 'vitest';
import { fileExists, readFileContent, findFilesByPattern } from '../../src/utils/fs.js';
import { join } from 'node:path';

const cwd = '/Users/lolo/Documents/code/vibelint';

describe('fileExists', () => {
  it('returns true for an existing file', async () => {
    const result = await fileExists(join(cwd, 'package.json'));
    expect(result).toBe(true);
  });

  it('returns false for a nonexistent file', async () => {
    const result = await fileExists('/nonexistent/file.txt');
    expect(result).toBe(false);
  });
});

describe('readFileContent', () => {
  it('returns content of an existing file', async () => {
    const content = await readFileContent(join(cwd, 'package.json'));
    expect(content).not.toBeNull();
    expect(content).toContain('vibelint');
  });

  it('returns null for a nonexistent file', async () => {
    const content = await readFileContent('/nonexistent/file.txt');
    expect(content).toBeNull();
  });
});

describe('findFilesByPattern', () => {
  it('finds TypeScript files matching a glob pattern', async () => {
    const files = await findFilesByPattern('src/**/*.ts', cwd);
    const names = files.map((f) => f.replace(cwd + '/', ''));
    expect(names.some((n) => n === 'src/index.ts')).toBe(true);
  });

  it('returns an empty array when no files match', async () => {
    const files = await findFilesByPattern('src/**/*.nonexistent', cwd);
    expect(files).toEqual([]);
  });
});
