import { ValidationError } from '../../errors/validationError.ts';

export function validateBlockRange(fromBlock: bigint, toBlock?: bigint): void {
  if (
    typeof fromBlock !== 'bigint' ||
    fromBlock < 0n ||
    (toBlock !== undefined && (typeof toBlock !== 'bigint' || toBlock < fromBlock))
  ) {
    throw new ValidationError(
      'INVALID_BLOCK_RANGE',
      'Expected a non-negative, ascending bigint range',
    );
  }
}
