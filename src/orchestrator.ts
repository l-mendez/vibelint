import { detectClaudeCode, findProjectSessions } from './detectors/claude-code.js';
import { parseSessionFile } from './parsers/claude-code.js';
import { runConfigAudit } from './analyzers/static/config-audit.js';
import { runPermissionsCheck } from './analyzers/static/permissions.js';
import { runRepoScan } from './analyzers/static/repo-scan.js';
import { analyzeEfficiency } from './analyzers/conversation/efficiency.js';
import { analyzePatterns } from './analyzers/conversation/patterns.js';
import { analyzeOutputQuality } from './analyzers/conversation/output-quality.js';
import { analyzeModelMismatch } from './analyzers/model-usage/mismatch.js';
import { analyzeTrends } from './analyzers/cross-session/trends.js';
import { computeSessionScore, computeRepoHealth } from './scoring/index.js';
import { claudeQuery } from './llm/client.js';
import { LLMCheckResponseSchema } from './schemas/index.js';
import { readFileContent, fileExists } from './utils/fs.js';
import { getRepoRoot, getRepoName, getTrackedFiles } from './utils/git.js';
import { estimateCostUSD, formatCost, formatTokenCount } from './utils/tokens.js';
import { MultiProgress } from './reporters/progress.js';
import {
  renderDetection,
  renderConfigSection,
  renderSessionReport,
  renderModelUsage,
  renderCrossSession,
  renderRepoHealth,
} from './reporters/terminal.js';
import { renderJsonReport } from './reporters/json.js';
import chalk from 'chalk';
import ora from 'ora';
import readline from 'node:readline';
import path from 'node:path';

export interface CliOptions {
  static: boolean;
  session?: string;
  last?: number;
  json: boolean;
  verbose: boolean;
  cost: boolean;
  noConfirm: boolean;
}

async function confirm(message: string): Promise<boolean> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => {
    rl.question(message, answer => { rl.close(); resolve(answer.toLowerCase() !== 'n'); });
  });
}

export async function run(options: CliOptions): Promise<void> {
  const isJson = options.json;
  const log = isJson ? () => {} : (msg: string) => console.log(msg);

  const cwd = process.cwd();

  // ── Step 1: Detect environment ────────────────────────────────────────────
  const spinner = isJson ? null : ora('Detecting environment…').start();

  const repoRoot = await getRepoRoot(cwd);
  const effectiveRoot = repoRoot ?? cwd;
  const repoName = getRepoName(effectiveRoot);
  const detection = await detectClaudeCode(effectiveRoot);

  spinner?.succeed('Environment detected');

  log(renderDetection({
    tool: detection.installed ? 'claude-code' : 'claude-code (not installed)',
    repo: repoName,
    sessionCount: detection.sessionFiles.length,
  }));

  // ── Step 2: Find and parse sessions ──────────────────────────────────────
  let sessionFiles = detection.sessionFiles.length > 0
    ? detection.sessionFiles
    : await findProjectSessions(effectiveRoot);

  // Filter by --session flag
  if (options.session !== undefined) {
    const sessionFilter = options.session;
    // Try to match by UUID substring or by index (1-based)
    const index = parseInt(sessionFilter, 10);
    if (!isNaN(index) && index >= 1 && index <= sessionFiles.length) {
      sessionFiles = [sessionFiles[index - 1]];
    } else {
      sessionFiles = sessionFiles.filter(f => path.basename(f).includes(sessionFilter));
    }
  }

  // Filter by --last flag
  if (options.last !== undefined && options.last > 0) {
    sessionFiles = sessionFiles.slice(0, options.last);
  }

  const parseSpinner = isJson ? null : ora('Parsing sessions…').start();
  const parsedSessions = await Promise.all(sessionFiles.map(f => parseSessionFile(f)));
  const sessions = parsedSessions.filter(s => s !== null);
  parseSpinner?.succeed(`Parsed ${sessions.length} session(s)`);

  // ── Step 3: Read config files ─────────────────────────────────────────────
  const claudeMdPath = path.join(effectiveRoot, 'CLAUDE.md');
  const packageJsonPath = path.join(effectiveRoot, 'package.json');
  const settingsPath = path.join(effectiveRoot, '.claude', 'settings.json');
  const commandsDir = path.join(effectiveRoot, '.claude', 'commands');

  const claudeMdContent = await readFileContent(claudeMdPath);
  const packageJsonContent = await readFileContent(packageJsonPath);
  const settingsContent = await readFileContent(settingsPath);
  const hasClaudeCommands = await fileExists(commandsDir);

  let packageJson: Record<string, unknown> | null = null;
  if (packageJsonContent !== null) {
    try {
      packageJson = JSON.parse(packageJsonContent) as Record<string, unknown>;
    } catch {
      packageJson = null;
    }
  }

  let settings: { permissions?: { allow?: string[]; deny?: string[] } } | null = null;
  if (settingsContent !== null) {
    try {
      settings = JSON.parse(settingsContent) as { permissions?: { allow?: string[]; deny?: string[] } };
    } catch {
      settings = null;
    }
  }

  const trackedFiles = await getTrackedFiles(effectiveRoot);

  // Count progress events across all sessions for permissions check
  const progressEventCount = 0; // We don't have direct progress event count from NormalizedSession

  // ── Step 4: Run static checks ─────────────────────────────────────────────
  const staticSpinner = isJson ? null : ora('Running static checks…').start();

  const sessionPrompts = sessions.map(s => s.initialPrompt);

  const [configAuditResults, permissionsResults, repoScanResults] = await Promise.all([
    runConfigAudit({ repoPath: effectiveRoot, claudeMdContent, trackedFiles, packageJson }),
    runPermissionsCheck({ settings, progressEventCount }),
    runRepoScan({ claudeMdContent, trackedFiles, hasClaudeCommands, sessionPrompts }),
  ]);

  const allConfigChecks = [...configAuditResults, ...permissionsResults, ...repoScanResults];

  staticSpinner?.succeed('Static checks complete');

  // Build passed checks list for config section display
  const allConfigCheckIds = [
    'empty-claude-md', 'stale-claude-md', 'bloated-config',
    'missing-tool-conventions', 'test-strategy-gap', 'missing-dependency-context',
    'permissions-too-broad', 'permissions-too-narrow',
    'missing-project-context', 'undocumented-architecture', 'no-custom-commands',
  ];
  const failedIds = new Set(allConfigChecks.map(c => c.id));
  const passedChecks = allConfigCheckIds
    .filter(id => !failedIds.has(id))
    .map(id => ({ id, label: `${id} OK` }));

  log(renderConfigSection(allConfigChecks, passedChecks));

  // ── Step 5: Handle --static flag ──────────────────────────────────────────
  if (options.static) {
    const repoHealth = computeRepoHealth(allConfigChecks, []);
    log(renderRepoHealth(repoHealth));

    if (isJson) {
      console.log(renderJsonReport({
        checks: allConfigChecks,
        sessionScores: [],
        repoHealth,
      }));
    }

    if (repoHealth.overallScore < 50) {
      process.exit(1);
    }
    return;
  }

  // ── Step 6: Handle --cost flag ────────────────────────────────────────────
  if (options.cost) {
    let actualCost = 0;
    let optimalCost = 0;
    let overpowered = 0;
    let underpowered = 0;

    for (const session of sessions) {
      for (const usage of session.modelUsage) {
        actualCost += estimateCostUSD(usage.totalInputTokens, usage.totalOutputTokens, usage.model);
        optimalCost += estimateCostUSD(usage.totalInputTokens, usage.totalOutputTokens, 'claude-sonnet-4-6');
      }
      const mismatchChecks = analyzeModelMismatch(session);
      if (mismatchChecks.some(c => c.id === 'overpowered-model')) overpowered++;
      if (mismatchChecks.some(c => c.id === 'underpowered-model')) underpowered++;
    }

    const days = sessions.length > 0
      ? Math.max(1, Math.round(
          (new Date(sessions[0].startedAt).getTime() -
            new Date(sessions[sessions.length - 1].startedAt).getTime()) /
          (1000 * 60 * 60 * 24),
        ))
      : 0;

    log(renderModelUsage({ actualCost, optimalCost, overpowered, underpowered }, days, sessions.length));
    return;
  }

  // ── Step 7: Confirm token spend ───────────────────────────────────────────
  if (sessions.length === 0) {
    log(chalk.yellow('No sessions found to analyze.'));
    return;
  }

  const totalTokens = sessions.reduce(
    (sum, s) => sum + s.totalInputTokens + s.totalOutputTokens,
    0,
  );
  const estimatedQueryCost = estimateCostUSD(totalTokens * 5, totalTokens, 'claude-sonnet-4-6');

  if (!options.noConfirm && !isJson) {
    const proceed = await confirm(
      `\nEstimated LLM analysis cost: ${formatCost(estimatedQueryCost)} (${formatTokenCount(totalTokens)} session tokens)\nProceed? [Y/n] `,
    );
    if (!proceed) {
      log(chalk.yellow('Aborted.'));
      return;
    }
  }

  // ── Step 8: Run LLM checks per session ───────────────────────────────────
  const queryFn = (prompt: string) => claudeQuery(prompt, LLMCheckResponseSchema);

  const allSessionChecks: Array<{ session: typeof sessions[0]; checks: typeof allConfigChecks }> = [];
  const sessionScores = [];

  for (const session of sessions) {
    log('');
    log(chalk.bold(`Analyzing session: ${session.slug}`));

    const progress = isJson ? null : new MultiProgress(['Efficiency', 'Patterns', 'Output quality', 'Model mismatch']);
    progress?.start();

    progress?.update('Efficiency', 'running');
    progress?.update('Patterns', 'running');
    progress?.update('Output quality', 'running');
    progress?.update('Model mismatch', 'running');

    const [effResults, patternResults, outputQualResults] = await Promise.all([
      analyzeEfficiency(session, queryFn).then(r => {
        progress?.update('Efficiency', 'done');
        return r;
      }),
      analyzePatterns(session, claudeMdContent, queryFn).then(r => {
        progress?.update('Patterns', 'done');
        return r;
      }),
      analyzeOutputQuality(session, claudeMdContent, queryFn).then(r => {
        progress?.update('Output quality', 'done');
        return r;
      }),
    ]);

    const mismatchResults = analyzeModelMismatch(session);
    progress?.update('Model mismatch', 'done');

    progress?.stop();

    const sessionChecks = [...effResults, ...patternResults, ...outputQualResults, ...mismatchResults];

    const primaryModel = session.modelUsage.length > 0
      ? session.modelUsage[0].model.replace('claude-', '').split('-')[0]
      : 'unknown';

    const score = computeSessionScore(session.id, session.slug, sessionChecks);
    sessionScores.push(score);
    allSessionChecks.push({ session, checks: sessionChecks });

    log(renderSessionReport(
      score,
      sessionChecks,
      {
        messages: session.messages.length,
        tokens: session.totalInputTokens + session.totalOutputTokens,
        files: session.filesChanged.length,
        model: primaryModel,
        initialPrompt: session.initialPrompt,
      },
    ));
  }

  // ── Step 9: Cross-session analysis ────────────────────────────────────────
  let crossSessionChecks: typeof allConfigChecks = [];
  const isSessionScoped = options.session !== undefined;

  if (sessions.length > 1 && !isSessionScoped) {
    const crossSpinner = isJson ? null : ora('Running cross-session analysis…').start();
    const perSessionCheckResults = allSessionChecks.flatMap(({ checks }) => checks);
    crossSessionChecks = await analyzeTrends(sessions, sessionScores, perSessionCheckResults, queryFn);
    crossSpinner?.succeed('Cross-session analysis complete');
    log(renderCrossSession(crossSessionChecks));
  }

  // ── Step 10: Model usage summary ─────────────────────────────────────────
  let actualCost = 0;
  let optimalCost = 0;
  let overpowered = 0;
  let underpowered = 0;

  for (const session of sessions) {
    for (const usage of session.modelUsage) {
      actualCost += estimateCostUSD(usage.totalInputTokens, usage.totalOutputTokens, usage.model);
      optimalCost += estimateCostUSD(usage.totalInputTokens, usage.totalOutputTokens, 'claude-sonnet-4-6');
    }
    const mismatchChecks = analyzeModelMismatch(session);
    if (mismatchChecks.some(c => c.id === 'overpowered-model')) overpowered++;
    if (mismatchChecks.some(c => c.id === 'underpowered-model')) underpowered++;
  }

  const days = sessions.length > 1
    ? Math.max(1, Math.round(
        (new Date(sessions[0].startedAt).getTime() -
          new Date(sessions[sessions.length - 1].startedAt).getTime()) /
        (1000 * 60 * 60 * 24),
      ))
    : 1;

  log(renderModelUsage({ actualCost, optimalCost, overpowered, underpowered }, days, sessions.length));

  // ── Step 11: Repo health ──────────────────────────────────────────────────
  const combinedChecks = [...allConfigChecks, ...crossSessionChecks];
  const repoHealth = computeRepoHealth(combinedChecks, sessionScores);
  log(renderRepoHealth(repoHealth));

  // ── Step 12: JSON output ──────────────────────────────────────────────────
  if (isJson) {
    const allChecks = [
      ...allConfigChecks,
      ...allSessionChecks.flatMap(({ checks }) => checks),
      ...crossSessionChecks,
    ];
    console.log(renderJsonReport({
      checks: allChecks,
      sessionScores,
      repoHealth,
    }));
  }

  // ── Step 13: Exit code ────────────────────────────────────────────────────
  if (repoHealth.overallScore < 50) {
    process.exit(1);
  }
}
