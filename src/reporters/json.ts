import type { CheckResult, SessionScore, RepoHealth } from '../schemas/index.js';

export interface JsonReportInput {
  checks: CheckResult[];
  sessionScores: SessionScore[];
  repoHealth: RepoHealth;
}

export function renderJsonReport(input: JsonReportInput): string {
  return JSON.stringify(input, null, 2);
}
