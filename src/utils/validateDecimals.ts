import { ValidationError } from '../errors/validationError.ts';

export function validateDecimals(decimals: number): void {
  if (!Number.isSafeInteger(decimals) || decimals < 0 || decimals > 255) {
    throw new ValidationError('INVALID_DECIMALS', 'Decimals must be an integer between 0 and 255');
  }
}
