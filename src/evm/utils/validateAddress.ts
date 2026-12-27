import { isAddress, zeroAddress, type Address } from 'viem';
import { ValidationError } from '../../errors/validationError.ts';

export function validateAddress(address: string, { allowZero = false } = {}): Address {
  if (
    typeof address !== 'string' ||
    !isAddress(address) ||
    (!allowZero && address === zeroAddress)
  ) {
    throw new ValidationError(
      'INVALID_ADDRESS',
      allowZero ? 'Expected an EVM address' : 'Expected a non-zero EVM address',
    );
  }
  return address;
}
