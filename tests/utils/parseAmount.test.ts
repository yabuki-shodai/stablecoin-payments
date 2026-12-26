import { describe, expect, it } from 'vitest';
import { formatAmount } from '../../src/utils/formatAmount.ts';
import { parseAmount } from '../../src/utils/parseAmount.ts';

describe('parseAmount', () => {
  it.each([
    ['42', 0, 42n],
    ['0', 0, 0n],
    ['0.000000', 6, 0n],
    ['1500', 6, 1_500_000_000n],
    ['12.34', 6, 12_340_000n],
    ['0.000001', 6, 1n],
    ['1.234567', 6, 1_234_567n],
    ['0.000000000000000001', 18, 1n],
    ['1.234567890123456789', 18, 1_234_567_890_123_456_789n],
    ['123456789012345678901234567890.123456', 6, 123456789012345678901234567890123456n],
    ['0.' + '0'.repeat(254) + '1', 255, 1n],
  ])('金額 %s を小数桁数 %i で最小単位に変換する', (amount, decimals, expected) => {
    expect(parseAmount(amount, decimals)).toBe(expected);
  });

  it.each([
    ['1.0', 0],
    ['1.2345678', 6],
    ['1.2345670', 6],
    ['0.0000000000000000001', 18],
  ])('金額 %s が小数桁数 %i を超えたら丸めずに拒否する', (amount, decimals) => {
    expect(() => parseAmount(amount, decimals)).toThrow(RangeError);
  });

  it.each([
    '',
    ' ',
    ' 1',
    '1 ',
    '1 2',
    '1\n',
    '-1',
    '+1',
    '1e3',
    '1E-3',
    'abc',
    '0x10',
    '1.2.3',
    '.5',
    '1.',
  ])('不正な形式の金額 %j を拒否する', (amount) => {
    expect(() => parseAmount(amount, 6)).toThrow(TypeError);
  });

  it.each([-1, 256, 1.5])('不正な小数桁数 %s を拒否する', (decimals) => {
    expect(() => parseAmount('1', decimals)).toThrow(RangeError);
  });

  it('上限の1024文字まで正確に変換する', () => {
    expect(parseAmount('9'.repeat(1024), 0)).toBe(10n ** 1024n - 1n);
  });

  it('上限を超える1025文字の入力を拒否する', () => {
    expect(() => parseAmount('9'.repeat(1025), 0)).toThrow(RangeError);
  });
});

describe('金額と最小単位の相互変換', () => {
  it.each([
    ['0.000000', 6, '0'],
    ['0012.003400', 6, '12.0034'],
    ['9007199254740993.000000000000000001', 18, '9007199254740993.000000000000000001'],
  ])('金額 %s を往復変換すると精度を保ったまま正規化される', (amount, decimals, expected) => {
    expect(formatAmount(parseAmount(amount, decimals), decimals)).toBe(expected);
  });

  it.each([
    [0n, 0],
    [1n, 6],
    [1n, 18],
    [1n, 255],
    [123_456_789_012_345_678_901_234_567_890n, 18],
  ])('最小単位 %s を小数桁数 %i で往復変換しても値が変わらない', (units, decimals) => {
    expect(parseAmount(formatAmount(units, decimals), decimals)).toBe(units);
  });
});
