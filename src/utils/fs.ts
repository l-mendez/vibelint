import { access, readFile } from 'node:fs/promises';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Returns true if a file exists at the given path, false otherwise.
 */
export async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Reads and returns the content of a file as a string.
 * Returns null if the file does not exist or cannot be read.
 */
export async function readFileContent(filePath: string): Promise<string | null> {
  try {
    const content = await readFile(filePath, 'utf-8');
    return content;
  } catch {
    return null;
  }
}

/**
 * Converts a glob pattern to a RegExp character-by-character.
 * Supports `**\/` (any path segments), `**` (any chars including `/`),
 * `*` (any non-separator chars), and `?` (single non-separator char).
 */
function globToRegExp(pattern: string): RegExp {
  const SPECIAL = new Set(['.', '+', '^', '$', '{', '}', '(', ')', '|', '[', ']', '\\']);
  let result = '';
  let i = 0;
  while (i < pattern.length) {
    if (pattern[i] === '*' && pattern[i + 1] === '*' && pattern[i + 2] === '/') {
      result += '(?:.+/)?';
      i += 3;
    } else if (pattern[i] === '*' && pattern[i + 1] === '*') {
      result += '.*';
      i += 2;
    } else if (pattern[i] === '*') {
      result += '[^/]*';
      i += 1;
    } else if (pattern[i] === '?') {
      result += '[^/]';
      i += 1;
    } else if (SPECIAL.has(pattern[i])) {
      result += '\\' + pattern[i];
      i += 1;
    } else {
      result += pattern[i];
      i += 1;
    }
  }
  return new RegExp(`^${result}$`);
}

/**
 * Recursively collects all file paths under a directory.
 */
async function collectFiles(dir: string): Promise<string[]> {
  const results: string[] = [];
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return results;
  }
  for (const entry of entries) {
    const full = join(dir, entry);
    let s;
    try {
      s = await stat(full);
    } catch {
      continue;
    }
    if (s.isDirectory()) {
      const sub = await collectFiles(full);
      results.push(...sub);
    } else {
      results.push(full);
    }
  }
  return results;
}

/**
 * Finds files matching a glob pattern relative to `cwd`.
 * Supports patterns like `src/**\/*.ts`.
 * Returns absolute file paths.
 */
export async function findFilesByPattern(pattern: string, cwd: string): Promise<string[]> {
  const regex = globToRegExp(pattern);
  const allFiles = await collectFiles(cwd);
  return allFiles.filter((absPath) => {
    const rel = absPath.startsWith(cwd + '/') ? absPath.slice(cwd.length + 1) : absPath;
    return regex.test(rel);
  });
}
