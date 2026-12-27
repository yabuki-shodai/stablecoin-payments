export type ValidationErrorCode =
  | 'INVALID_AMOUNT_TYPE'
  | 'INVALID_AMOUNT_FORMAT'
  | 'AMOUNT_TOO_LONG'
  | 'AMOUNT_PRECISION_EXCEEDED'
  | 'AMOUNT_NOT_POSITIVE'
  | 'INVALID_DECIMALS'
  | 'INVALID_TOKEN'
  | 'INVALID_ADDRESS'
  | 'INVALID_BLOCK_RANGE'
  | 'MISSING_TRANSFER_FILTER'
  | 'AMOUNT_OUT_OF_RANGE';

export class ValidationError extends Error {
  readonly code: ValidationErrorCode;

  constructor(code: ValidationErrorCode, message: string) {
    super(message);
    this.name = 'ValidationError';
    this.code = code;
  }
}
