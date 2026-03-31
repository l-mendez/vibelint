import chalk from 'chalk';
import { getRank } from '../scoring/index.js';
import { formatCost, formatTokenCount } from '../utils/tokens.js';
import type { CheckResult, SessionScore, RepoHealth } from '../schemas/index.js';

// Unicode constants
const FILLED = '\u2588';
const EMPTY = '\u2591';
const CHECKMARK = '\u2713';
const CROSS = '\u2717';
const WARNING = '\u26A0';
const INFO = '\u2139';
const BULLET = '\u25B8';

const BAR_WIDTH = 20;

/**
 * Returns a coloured 20-char score bar with score and rank label.
 * Example: ████████████████░░░░ 80/100  B  Solid
 */
export function renderScoreBar(score: number): string {
  const { rank, label } = getRank(score);
  const filled = Math.round((score / 100) * BAR_WIDTH);
  const empty = BAR_WIDTH - filled;
  const bar = FILLED.repeat(filled) + EMPTY.repeat(empty);

  let colorFn: (s: string) => string;
  switch (rank) {
    case 'S':
      colorFn = chalk.yellow;
      break;
    case 'A':
      colorFn = chalk.green;
      break;
    case 'B':
      colorFn = chalk.blue;
      break;
    case 'C':
      colorFn = chalk.yellow;
      break;
    case 'D':
      colorFn = chalk.rgb(255, 165, 0);
      break;
    case 'F':
      colorFn = chalk.red;
      break;
    default:
      colorFn = chalk.white;
  }

  return `${colorFn(bar)}  ${score}/100  ${rank}  ${label}`;
}

/**
 * Renders a single check line (error/warning/info) or a pass line.
 * Includes evidence and suggestion when present.
 */
export function renderCheckLine(
  check: CheckResult | null,
  passId?: string,
  passLabel?: string,
): string {
  if (check === null) {
    // Pass line
    const id = (passId ?? '').padEnd(28);
    return `  ${chalk.green(CHECKMARK)} ${id} ${passLabel ?? ''}`;
  }

  const lines: string[] = [];
  const id = check.id.padEnd(28);
  const deductionStr = check.deduction > 0 ? `  -${check.deduction}pts` : '';

  switch (check.severity) {
    case 'error':
      lines.push(`  ${chalk.red(CROSS)} ${id} ${check.title}${deductionStr}`);
      break;
    case 'warning':
      lines.push(`  ${chalk.yellow(WARNING)} ${id} ${check.title}${deductionStr}`);
      break;
    case 'info':
      lines.push(`  ${chalk.blue(INFO)} ${id} ${check.title}${deductionStr}`);
      break;
    default:
      lines.push(`  ${BULLET} ${id} ${check.title}${deductionStr}`);
  }

  // Show evidence details
  if (check.evidence && check.evidence.length > 0) {
    for (const e of check.evidence.slice(0, 5)) {
      lines.push(`      ${chalk.dim(e)}`);
    }
    if (check.evidence.length > 5) {
      lines.push(`      ${chalk.dim(`...and ${check.evidence.length - 5} more`)}`);
    }
  }

  // Show suggestion
  if (check.suggestion) {
    lines.push(`      ${chalk.cyan(BULLET)} ${chalk.cyan(check.suggestion)}`);
  }

  return lines.join('\n');
}

/**
 * Renders a full session report.
 */
export function renderSessionReport(
  score: SessionScore,
  checks: CheckResult[],
  stats: { messages: number; tokens: number; files: number; model: string; initialPrompt?: string },
): string {
  const lines: string[] = [];

  lines.push('');
  lines.push(chalk.bold(`Session: ${score.slug}`));

  // Show the initial prompt so user knows what this session was about
  if (stats.initialPrompt) {
    const truncated = stats.initialPrompt.length > 120
      ? stats.initialPrompt.slice(0, 120) + '…'
      : stats.initialPrompt;
    lines.push(`  ${chalk.dim('"' + truncated + '"')}`);
  }

  lines.push(
    `  Model: ${stats.model}  ` +
      `Messages: ${stats.messages}  ` +
      `Tokens: ${formatTokenCount(stats.tokens)}  ` +
      `Files: ${stats.files}`,
  );
  lines.push('');

  const findings = checks.filter((c) => c.deduction > 0 || c.severity !== 'info');
  if (findings.length > 0) {
    for (const check of findings) {
      lines.push(renderCheckLine(check));
    }
    lines.push('');
  }

  lines.push(renderScoreBar(score.finalScore));

  if (score.deductions.length > 0) {
    lines.push('');
    for (const d of score.deductions) {
      lines.push(`  ${BULLET} ${d.reason}: -${d.points}pts`);
    }
  }

  return lines.join('\n');
}

/**
 * Renders the overall repo health section.
 */
export function renderRepoHealth(health: RepoHealth): string {
  const lines: string[] = [];

  lines.push('');
  lines.push(chalk.bold('Repo Health'));
  lines.push(renderScoreBar(health.overallScore));

  if (health.topActions.length > 0) {
    lines.push('');
    lines.push(chalk.bold('Top Actions'));
    for (const action of health.topActions) {
      lines.push(`  ${BULLET} ${action.action}: +${action.pointsBack}pts`);
    }
  }

  return lines.join('\n');
}

/**
 * Renders the config audit section with pass/fail check lines.
 */
export function renderConfigSection(
  checks: CheckResult[],
  passedChecks: { id: string; label: string }[],
): string {
  const lines: string[] = [];

  const failCount = checks.length;
  const passCount = passedChecks.length;

  lines.push('');
  lines.push(chalk.bold(`CONFIG AUDIT  ${failCount} issues  ${passCount} passed`));

  for (const check of checks) {
    lines.push(renderCheckLine(check));
  }

  for (const p of passedChecks) {
    lines.push(renderCheckLine(null, p.id, p.label));
  }

  return lines.join('\n');
}

/**
 * Renders model usage summary across sessions.
 */
export function renderModelUsage(
  sessions: {
    actualCost: number;
    optimalCost: number;
    overpowered: number;
    underpowered: number;
  },
  days: number,
  sessionCount: number,
): string {
  const lines: string[] = [];

  lines.push('');
  lines.push(chalk.bold('Model Usage'));
  lines.push(`  Sessions: ${sessionCount}  Days: ${days}`);
  lines.push(`  Actual cost:  ${formatCost(sessions.actualCost)}`);
  lines.push(`  Optimal cost: ${formatCost(sessions.optimalCost)}`);
  lines.push(
    `  ${BULLET} Overpowered sessions: ${sessions.overpowered}  ` +
      `Underpowered: ${sessions.underpowered}`,
  );

  return lines.join('\n');
}

/**
 * Renders cross-session trend checks.
 */
export function renderCrossSession(checks: CheckResult[]): string {
  const lines: string[] = [];

  lines.push('');
  lines.push(chalk.bold('Cross-Session Trends'));

  if (checks.length === 0) {
    lines.push(`  ${chalk.green(CHECKMARK)} No cross-session issues detected`);
  } else {
    for (const check of checks) {
      lines.push(renderCheckLine(check));
    }
  }

  return lines.join('\n');
}

/**
 * Renders the detection summary (tool + repo + session count).
 */
export function renderDetection(detection: {
  tool: string;
  repo: string;
  sessionCount: number;
}): string {
  const lines: string[] = [];

  lines.push('');
  lines.push(chalk.bold('Detection'));
  lines.push(`  Tool:     ${detection.tool}`);
  lines.push(`  Repo:     ${detection.repo}`);
  lines.push(`  Sessions: ${detection.sessionCount}`);

  return lines.join('\n');
}
