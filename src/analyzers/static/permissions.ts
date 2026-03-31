import type { CheckResult } from '../../schemas/index.js';

export interface PermissionsInput {
  settings: { permissions?: { allow?: string[]; deny?: string[] } } | null;
  progressEventCount: number;
}

/**
 * Checks the permissions configuration for security and usability issues.
 */
export async function runPermissionsCheck(input: PermissionsInput): Promise<CheckResult[]> {
  const { settings, progressEventCount } = input;
  const results: CheckResult[] = [];

  if (settings === null) {
    return results;
  }

  const allow = settings.permissions?.allow ?? [];
  const deny = settings.permissions?.deny ?? [];

  // Check 1: permissions-too-broad
  const broadPatterns = allow.filter((p) => p === 'Bash(*)' || p === 'Write(*)');
  if (broadPatterns.length > 0) {
    results.push({
      id: 'permissions-too-broad',
      category: 'config',
      severity: 'warning',
      title: 'Permissions are too broad',
      description: 'The allow list contains wildcard permissions (Bash(*) or Write(*)) that grant unrestricted access.',
      suggestion: 'Restrict permissions to specific commands or paths, e.g. Bash(git:*) or Write(src/*).',
      evidence: broadPatterns.map((p) => `Broad permission: ${p}`),
      deduction: 5,
      autoFixable: false,
    });
  }

  // Check 2: permissions-too-narrow
  const isTooRestrictive =
    (deny.length > 2) || (allow.length === 0 && deny.length > 0);

  if (isTooRestrictive && progressEventCount > 20) {
    results.push({
      id: 'permissions-too-narrow',
      category: 'config',
      severity: 'info',
      title: 'Permissions may be too restrictive',
      description:
        'Permissions appear very restrictive while the session has a high number of progress events, which may indicate frequent permission prompts slowing down work.',
      suggestion: 'Consider expanding permissions to reduce interruptions for commonly needed operations.',
      evidence: [
        `Deny rules: ${deny.length}`,
        `Allow rules: ${allow.length}`,
        `Progress events: ${progressEventCount}`,
      ],
      deduction: 0,
      autoFixable: false,
    });
  }

  return results;
}
