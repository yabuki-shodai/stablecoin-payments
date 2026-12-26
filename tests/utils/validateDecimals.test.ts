import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../src/errors/validationError.ts';
import { validateDecimals } from '../../src/utils/validateDecimals.ts';

describe('validateDecimals', () => {
  it.each([0, 6, 18, 255])('小数桁数 %s を受け付ける', (decimals) => {
    expect(() => validateDecimals(decimals)).not.toThrow();
  });

  it.each([
    -1,
    256,
    1.5,
    NaN,
    Infinity,
    -Infinity,
    Number.MAX_SAFE_INTEGER,
    Number.MAX_SAFE_INTEGER + 1,
  ])('不正な小数桁数 %s を拒否する', (decimals) => {
    const run = () => validateDecimals(decimals);
    expect(run).toThrow(ValidationError);
    expect(run).toThrow(expect.objectContaining({ code: 'INVALID_DECIMALS' }));
  });
});
