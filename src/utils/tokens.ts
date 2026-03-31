/**
 * Per-million-token pricing for supported Claude models.
 * Values are in USD.
 */
export const PRICING: Record<string, { inputPerMillion: number; outputPerMillion: number }> = {
  sonnet: { inputPerMillion: 3.0, outputPerMillion: 15.0 },
  opus: { inputPerMillion: 15.0, outputPerMillion: 75.0 },
  haiku: { inputPerMillion: 0.25, outputPerMillion: 1.25 },
};

/**
 * Estimates the number of tokens in `text` using the simple heuristic:
 * ceil(charCount / 4).
 */
export function estimateTokens(text: string): number {
  if (text.length === 0) return 0;
  return Math.ceil(text.length / 4);
}

/**
 * Estimates the cost in USD for the given token counts and model.
 * Defaults to 'sonnet' if no model is supplied or the model is not recognised.
 */
export function estimateCostUSD(
  inputTokens: number,
  outputTokens: number,
  model: string = 'sonnet',
): number {
  const pricing = PRICING[model] ?? PRICING['sonnet'];
  const inputCost = (inputTokens / 1_000_000) * pricing.inputPerMillion;
  const outputCost = (outputTokens / 1_000_000) * pricing.outputPerMillion;
  return inputCost + outputCost;
}

/**
 * Formats a USD cost value as a dollar string, e.g. `$0.05`.
 */
export function formatCost(usd: number): string {
  return `$${usd.toFixed(2)}`;
}

/**
 * Formats a token count for human display:
 * - Below 1 000 : plain integer, e.g. `"500"`
 * - 1 000–999 999 : `"Xk"` or `"X.Xk"`, e.g. `"5k"`, `"12.5k"`
 * - 1 000 000+ : `"X.XM"`, e.g. `"1.5M"`
 */
export function formatTokenCount(tokens: number): string {
  if (tokens >= 1_000_000) {
    const m = tokens / 1_000_000;
    // Show one decimal place only when needed.
    return `${parseFloat(m.toFixed(1))}M`;
  }
  if (tokens >= 1_000) {
    const k = tokens / 1_000;
    return `${parseFloat(k.toFixed(1))}k`;
  }
  return String(tokens);
}
