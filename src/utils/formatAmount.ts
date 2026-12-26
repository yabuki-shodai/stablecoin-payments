import { validateDecimals } from './validateDecimals.ts';

export function formatAmount(amount: bigint, decimals: number): string {
  validateDecimals(decimals);
  if (decimals === 0) return amount.toString();

  const negative = amount < 0n;
  const digits = (negative ? -amount : amount).toString().padStart(decimals + 1, '0');
  const whole = digits.slice(0, -decimals);
  const fraction = digits.slice(-decimals).replace(/0+$/, '');
  return (negative ? '-' : '') + whole + (fraction ? `.${fraction}` : '');
}
