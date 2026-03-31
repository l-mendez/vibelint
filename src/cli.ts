import { Command } from 'commander';
import { run } from './orchestrator.js';

export function createCli(): Command {
  const program = new Command();
  program
    .name('vibelint')
    .description('Linter and analyzer for AI-assisted coding sessions')
    .version('0.1.0')
    .option('--static', 'Only run static checks (zero tokens, instant)', false)
    .option('--session <id>', 'Analyze a specific session by UUID or index')
    .option('--last <n>', 'Analyze last N sessions', parseInt)
    .option('--json', 'Output as JSON (for CI/piping)', false)
    .option('--verbose', 'Show detailed explanations for each check', false)
    .option('--cost', 'Show only the model usage / cost analysis section', false)
    .option('--no-confirm', 'Skip the token usage confirmation prompt')
    .action(async (options) => {
      await run({
        static: options.static,
        session: options.session,
        last: options.last,
        json: options.json,
        verbose: options.verbose,
        cost: options.cost,
        noConfirm: !options.confirm,
      });
    });
  return program;
}
