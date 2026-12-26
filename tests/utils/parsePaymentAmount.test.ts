import { describe, expect, it } from 'vitest';
import { parsePaymentAmount } from '../../src/utils/parseAmount.ts';

describe('parsePaymentAmount', () => {
  it.each([
    ['0.000001', 6, 1n],
    ['1500', 18, 1_500_000_000_000_000_000_000n],
  ])('正の決済金額 %s を小数桁数 %i で最小単位に変換する', (amount, decimals, expected) => {
    expect(parsePaymentAmount(amount, decimals)).toBe(expected);
  });

  it.each(['0', '0.000000', '000.00'])('ゼロの決済金額 %s を拒否する', (amount) => {
    expect(() => parsePaymentAmount(amount, 6)).toThrow(RangeError);
  });

  it('負の決済金額を拒否する', () => {
    expect(() => parsePaymentAmount('-1', 6)).toThrow(TypeError);
  });
});
