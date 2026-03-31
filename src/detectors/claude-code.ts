import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileExists } from '../utils/fs.js';

const execFileAsync = promisify(execFile);

export interface ClaudeCodeDetection {
  installed: boolean;
  authenticated: boolean;
  claudeDir: string;
  projectDir: string | null;
  sessionFiles: string[];
}

export function encodeProjectPath(projectPath: string): string {
  const normalized = projectPath.endsWith('/') ? projectPath.slice(0, -1) : projectPath;
  return normalized.replace(/\//g, '-');
}

export async function detectClaudeCode(repoPath?: string): Promise<ClaudeCodeDetection> {
  const claudeDir = path.join(os.homedir(), '.claude');
  const installed = await checkInstalled();
  const authenticated = await fileExists(claudeDir);

  let projectDir: string | null = null;
  let sessionFiles: string[] = [];

  if (authenticated && repoPath) {
    const encoded = encodeProjectPath(repoPath);
    const projPath = path.join(claudeDir, 'projects', encoded);
    if (await fileExists(projPath)) {
      projectDir = projPath;
      sessionFiles = await listSessionFiles(projPath);
    }
  }

  return { installed, authenticated, claudeDir, projectDir, sessionFiles };
}

export async function findProjectSessions(repoPath: string): Promise<string[]> {
  const claudeDir = path.join(os.homedir(), '.claude');
  const encoded = encodeProjectPath(repoPath);
  const projPath = path.join(claudeDir, 'projects', encoded);
  if (!(await fileExists(projPath))) return [];
  return listSessionFiles(projPath);
}

async function checkInstalled(): Promise<boolean> {
  try {
    await execFileAsync('which', ['claude']);
    return true;
  } catch {
    return false;
  }
}

async function listSessionFiles(projectDir: string): Promise<string[]> {
  try {
    const entries = await readdir(projectDir);
    const jsonlFiles: string[] = [];
    for (const entry of entries) {
      if (entry.endsWith('.jsonl')) {
        jsonlFiles.push(path.join(projectDir, entry));
      }
    }
    const withStats = await Promise.all(
      jsonlFiles.map(async (f) => {
        const s = await stat(f);
        return { path: f, mtime: s.mtimeMs };
      })
    );
    withStats.sort((a, b) => b.mtime - a.mtime);
    return withStats.map(s => s.path);
  } catch {
    return [];
  }
}
