import type { Address } from 'viem';
import type { Token } from '../../types/token.ts';
import { validateDecimals } from '../../utils/validateDecimals.ts';
import { validateAddress } from './validateAddress.ts';

export function validateToken(token: Token): Address {
  validateDecimals(token?.decimals);
  return validateAddress(token.address);
}
