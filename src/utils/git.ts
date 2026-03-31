import { exec } from 'node:child_process';
import { basename } from 'node:path';
import { promisify } from 'node:util';

const execAsync = promisify(exec);

/**
 * Returns the root of the git repository containing `cwd`,
 * or null if the directory is not inside a git repo.
 */
export async function getRepoRoot(cwd: string): Promise<string | null> {
  try {
    const { stdout } = await execAsync('git rev-parse --show-toplevel', { cwd });
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

/**
 * Extracts the repository name (basename) from a filesystem path.
 */
export function getRepoName(repoPath: string): string {
  // Remove trailing slashes before taking the basename.
  return basename(repoPath.replace(/\/+$/, ''));
}

/**
 * Returns the list of files tracked by git in the given working directory.
 */
export async function getTrackedFiles(cwd: string): Promise<string[]> {
  try {
    const { stdout } = await execAsync('git ls-files', { cwd });
    return stdout
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
  } catch {
    return [];
  }
}

/**
 * Returns the date of the last git commit that modified `filePath`,
 * or null if the file has no git history or the command fails.
 */
export async function getFileLastModified(filePath: string, cwd: string): Promise<Date | null> {
  try {
    const { stdout } = await execAsync(
      `git log -1 --format=%aI -- ${JSON.stringify(filePath)}`,
      { cwd },
    );
    const trimmed = stdout.trim();
    if (!trimmed) return null;
    const date = new Date(trimmed);
    return isNaN(date.getTime()) ? null : date;
  } catch {
    return null;
  }
}
