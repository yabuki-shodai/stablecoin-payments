import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../src/errors/validationError.ts';
import { formatAmount } from '../../src/utils/formatAmount.ts';

describe('formatAmount', () => {
  it.each([
    [42n, 0, '42'],
    [-42n, 0, '-42'],
    [0n, 6, '0'],
    [1_500_000_000n, 6, '1500'],
    [1_230_000n, 6, '1.23'],
    [4_500n, 6, '0.0045'],
    [1n, 6, '0.000001'],
    [-1n, 6, '-0.000001'],
    [-12_340_000n, 6, '-12.34'],
    [1n, 18, '0.000000000000000001'],
    [9_007_199_254_740_993_000_000_000_000_000_001n, 18, '9007199254740993.000000000000000001'],
    [1n, 255, '0.' + '0'.repeat(254) + '1'],
  ])('最小単位 %s を小数桁数 %i で %s に変換する', (units, decimals, expected) => {
    expect(formatAmount(units, decimals)).toBe(expected);
  });

  it.each([-1, 256, 1.5])('不正な小数桁数 %s を拒否する', (decimals) => {
    const run = () => formatAmount(1n, decimals);
    expect(run).toThrow(ValidationError);
    expect(run).toThrow(expect.objectContaining({ code: 'INVALID_DECIMALS' }));
  });
});
