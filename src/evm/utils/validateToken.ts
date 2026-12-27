import type { Address } from 'viem';
import { ValidationError } from '../../errors/validationError.ts';
import type { Token } from '../../types/token.ts';
import { validateDecimals } from '../../utils/validateDecimals.ts';
import { validateAddress } from './validateAddress.ts';

export function validateToken(token: Token): Address {
  if (!token) throw new ValidationError('INVALID_TOKEN', 'Expected a token');
  validateDecimals(token.decimals);
  return validateAddress(token.address);
}
