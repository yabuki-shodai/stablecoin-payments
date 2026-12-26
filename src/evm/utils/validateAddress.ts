import { isAddress, zeroAddress, type Address } from 'viem';
import { ValidationError } from '../../errors/validationError.ts';

export function validateAddress(address: string): Address {
  if (typeof address !== 'string' || !isAddress(address) || address === zeroAddress) {
    throw new ValidationError('INVALID_ADDRESS', 'Expected a non-zero EVM address');
  }
  return address;
}
