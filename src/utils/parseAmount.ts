import { ValidationError } from '../errors/validationError.ts';
import { validateDecimals } from './validateDecimals.ts';

const MAX_AMOUNT_LENGTH = 1024;

export function parseAmount(amount: string, decimals: number): bigint {
  validateDecimals(decimals);
  if (typeof amount !== 'string') {
    throw new ValidationError('INVALID_AMOUNT_TYPE', 'Amount must be a string');
  }
  if (amount.length > MAX_AMOUNT_LENGTH) {
    throw new ValidationError('AMOUNT_TOO_LONG', `Amount exceeds ${MAX_AMOUNT_LENGTH} characters`);
  }
  if (!/^\d+(?:\.\d+)?$/.test(amount)) {
    throw new ValidationError('INVALID_AMOUNT_FORMAT', 'Amount must be a decimal string');
  }

  const [whole, fraction = ''] = amount.split('.');
  if (fraction.length > decimals) {
    throw new ValidationError(
      'AMOUNT_PRECISION_EXCEEDED',
      `Amount exceeds ${decimals} decimal places`,
    );
  }
  return BigInt(whole + fraction.padEnd(decimals, '0'));
}

export function parsePaymentAmount(amount: string, decimals: number): bigint {
  const units = parseAmount(amount, decimals);
  if (units <= 0n) {
    throw new ValidationError('AMOUNT_NOT_POSITIVE', 'Amount must be positive');
  }
  return units;
}
