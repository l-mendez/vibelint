import { describe, it, expect } from 'vitest';
import {
  estimateTokens,
  estimateCostUSD,
  formatCost,
  formatTokenCount,
  PRICING,
} from '../../src/utils/tokens.js';

describe('PRICING', () => {
  it('has entries for sonnet, opus, and haiku', () => {
    expect(PRICING).toHaveProperty('sonnet');
    expect(PRICING).toHaveProperty('opus');
    expect(PRICING).toHaveProperty('haiku');
  });

  it('each model has inputPerMillion and outputPerMillion', () => {
    for (const model of Object.values(PRICING)) {
      expect(model).toHaveProperty('inputPerMillion');
      expect(model).toHaveProperty('outputPerMillion');
    }
  });
});

describe('estimateTokens', () => {
  it('returns ceil(length / 4) for a non-empty string', () => {
    // 'hello world' is 11 chars → ceil(11/4) = 3
    expect(estimateTokens('hello world')).toBe(3);
  });

  it('returns 0 for an empty string', () => {
    expect(estimateTokens('')).toBe(0);
  });

  it('handles longer strings', () => {
    const text = 'a'.repeat(100);
    expect(estimateTokens(text)).toBe(25);
  });
});

describe('estimateCostUSD', () => {
  it('returns a positive number for non-zero input tokens', () => {
    expect(estimateCostUSD(1000, 0)).toBeGreaterThan(0);
  });

  it('returns 0 for zero tokens', () => {
    expect(estimateCostUSD(0, 0)).toBe(0);
  });

  it('uses sonnet pricing by default', () => {
    const cost = estimateCostUSD(1_000_000, 0);
    expect(cost).toBe(PRICING.sonnet.inputPerMillion);
  });

  it('accepts a model name override', () => {
    const opus = estimateCostUSD(1_000_000, 0, 'opus');
    const haiku = estimateCostUSD(1_000_000, 0, 'haiku');
    expect(opus).toBeGreaterThan(haiku);
  });
});

describe('formatCost', () => {
  it('formats 0.05 as $0.05', () => {
    expect(formatCost(0.05)).toBe('$0.05');
  });

  it('formats 4.82 as $4.82', () => {
    expect(formatCost(4.82)).toBe('$4.82');
  });

  it('formats 0 as $0.00', () => {
    expect(formatCost(0)).toBe('$0.00');
  });
});

describe('formatTokenCount', () => {
  it('formats counts below 1000 as plain number', () => {
    const result = formatTokenCount(500);
    expect(result).toBe('500');
  });

  it('formats counts in thousands as Xk', () => {
    const result = formatTokenCount(5000);
    expect(result).toBe('5k');
  });

  it('formats counts in millions as X.XM', () => {
    const result = formatTokenCount(1_500_000);
    expect(result).toBe('1.5M');
  });

  it('formats 12500 as 12.5k', () => {
    expect(formatTokenCount(12_500)).toBe('12.5k');
  });
});
