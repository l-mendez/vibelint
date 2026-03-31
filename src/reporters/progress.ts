import chalk from 'chalk';

// Unicode spinner frames
const SPINNER_FRAMES = ['\u25D0', '\u25D3', '\u25D1', '\u25D2'];

export interface ProgressLine {
  label: string;
  status: 'pending' | 'running' | 'done' | 'failed' | 'skipped';
}

export class MultiProgress {
  private lines: ProgressLine[];
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private frameIndex = 0;
  private started = false;

  constructor(labels: string[]) {
    this.lines = labels.map((label) => ({ label, status: 'pending' as const }));
  }

  start(): void {
    // Print initial blank lines so we have room to overwrite
    for (const line of this.lines) {
      process.stdout.write(this.renderLine(line) + '\n');
    }
    this.started = true;

    this.intervalId = setInterval(() => {
      this.frameIndex = (this.frameIndex + 1) % SPINNER_FRAMES.length;
      this._render();
    }, 100);
  }

  update(label: string, status: ProgressLine['status']): void {
    const line = this.lines.find((l) => l.label === label);
    if (line) {
      line.status = status;
    }
    if (this.started) {
      this._render();
    }
  }

  stop(): void {
    if (this.intervalId !== null) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    if (this.started) {
      this._render();
      process.stdout.write('\n');
    }
  }

  private _render(): void {
    // Move cursor up to rewrite all lines
    process.stdout.write(`\u001B[${this.lines.length}A`);
    for (const line of this.lines) {
      process.stdout.write('\r\u001B[K' + this.renderLine(line) + '\n');
    }
  }

  private renderLine(line: ProgressLine): string {
    switch (line.status) {
      case 'done':
        return `  ${chalk.green('\u2713')} ${line.label}`;
      case 'failed':
        return `  ${chalk.red('\u2717')} ${line.label}`;
      case 'skipped':
        return `  ${chalk.yellow('-')} ${line.label}`;
      case 'running':
        return `  ${chalk.cyan(SPINNER_FRAMES[this.frameIndex])} ${line.label}`;
      case 'pending':
      default:
        return `  ${chalk.dim('\u25E6')} ${line.label}`;
    }
  }
}
