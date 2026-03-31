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
      const fullPath = path.join(projectDir, entry);

      if (entry.endsWith('.jsonl')) {
        // Top-level JSONL files (standard format)
        jsonlFiles.push(fullPath);
      } else if (!entry.includes('.')) {
        // UUID directory — check for JSONL inside and in subagents/
        const s = await safeStat(fullPath);
        if (s?.isDirectory()) {
          const subEntries = await safeReaddir(fullPath);
          for (const sub of subEntries) {
            if (sub.endsWith('.jsonl')) {
              jsonlFiles.push(path.join(fullPath, sub));
            }
          }
          // Also check subagents/ subdirectory
          const subagentsDir = path.join(fullPath, 'subagents');
          const subagentEntries = await safeReaddir(subagentsDir);
          for (const sub of subagentEntries) {
            if (sub.endsWith('.jsonl')) {
              jsonlFiles.push(path.join(subagentsDir, sub));
            }
          }
        }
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

async function safeReaddir(dir: string): Promise<string[]> {
  try {
    return await readdir(dir);
  } catch {
    return [];
  }
}

async function safeStat(filePath: string): Promise<Awaited<ReturnType<typeof stat>> | null> {
  try {
    return await stat(filePath);
  } catch {
    return null;
  }
}
