import type { NormalizedSession, CheckResult, ModelUsage } from '../../schemas/index.js';

/**
 * Returns the model with the highest messageCount from the session.
 */
export function getPrimaryModel(session: NormalizedSession): ModelUsage | null {
  if (session.modelUsage.length === 0) return null;
  return session.modelUsage.reduce((best, current) =>
    current.messageCount > best.messageCount ? current : best,
  );
}

/**
 * Returns true if the model string contains 'opus'.
 */
export function isOpus(model: string): boolean {
  return model.toLowerCase().includes('opus');
}

/**
 * Returns true if the model string contains 'haiku'.
 */
export function isHaiku(model: string): boolean {
  return model.toLowerCase().includes('haiku');
}

/**
 * Analyzes model usage for mismatches between task complexity and model power.
 * Fully deterministic — no LLM calls.
 */
export function analyzeModelMismatch(session: NormalizedSession): CheckResult[] {
  const results: CheckResult[] = [];
  const primary = getPrimaryModel(session);

  if (primary === null) return results;

  const totalMessages = session.messages.length;
  const userMessages = session.messages.filter((m) => m.role === 'user').length;
  const filesChanged = session.filesChanged.length;

  // Check 1: overpowered-model
  // Primary model is opus AND totalMessages < 5 AND filesChanged <= 2
  if (isOpus(primary.model) && totalMessages < 5 && filesChanged <= 2) {
    results.push({
      id: 'overpowered-model',
      category: 'model-usage',
      severity: 'warning',
      title: 'Overpowered Model for Simple Task',
      description: `Used ${primary.model} (opus-tier) for a trivial task with only ${totalMessages} messages and ${filesChanged} file(s) changed. A smaller model would suffice.`,
      suggestion: 'Consider using claude-haiku or claude-sonnet for simple, short tasks to reduce cost.',
      evidence: [
        `Model: ${primary.model}`,
        `Total messages: ${totalMessages}`,
        `Files changed: ${filesChanged}`,
      ],
      deduction: 5,
      autoFixable: false,
    });
  }

  // Check 2: underpowered-model
  // Primary model is haiku AND (totalMessages > 10 OR userMessages > 6)
  if (isHaiku(primary.model) && (totalMessages > 10 || userMessages > 6)) {
    results.push({
      id: 'underpowered-model',
      category: 'model-usage',
      severity: 'error',
      title: 'Underpowered Model for Complex Task',
      description: `Used ${primary.model} (haiku-tier) for a complex task with ${totalMessages} messages (${userMessages} user messages). A more capable model would handle this better.`,
      suggestion: 'Use claude-sonnet or claude-opus for complex, multi-step tasks requiring sustained reasoning.',
      evidence: [
        `Model: ${primary.model}`,
        `Total messages: ${totalMessages}`,
        `User messages: ${userMessages}`,
      ],
      deduction: 8,
      autoFixable: false,
    });
  }

  // Check 3: effort-level-mismatch
  // Primary model is opus AND input/output token ratio > 30 AND totalMessages < 4 AND filesChanged <= 1
  if (isOpus(primary.model) && totalMessages < 4 && filesChanged <= 1) {
    const totalOutput = primary.totalOutputTokens;
    if (totalOutput > 0) {
      const ratio = primary.totalInputTokens / totalOutput;
      if (ratio > 30) {
        results.push({
          id: 'effort-level-mismatch',
          category: 'model-usage',
          severity: 'warning',
          title: 'Effort Level Mismatch',
          description: `Used ${primary.model} with a high input/output token ratio of ${ratio.toFixed(1)}:1 for a very short session (${totalMessages} messages, ${filesChanged} file changed). Heavy context loading with minimal output suggests poor session setup.`,
          suggestion: 'Provide a more focused prompt or break the task into smaller sessions to avoid loading excessive context.',
          evidence: [
            `Model: ${primary.model}`,
            `Input tokens: ${primary.totalInputTokens}`,
            `Output tokens: ${primary.totalOutputTokens}`,
            `Ratio: ${ratio.toFixed(1)}:1`,
            `Total messages: ${totalMessages}`,
          ],
          deduction: 3,
          autoFixable: false,
        });
      }
    }
  }

  return results;
}
