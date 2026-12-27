export type ValidationErrorCode =
  | 'INVALID_AMOUNT_TYPE'
  | 'INVALID_AMOUNT_FORMAT'
  | 'AMOUNT_TOO_LONG'
  | 'AMOUNT_PRECISION_EXCEEDED'
  | 'AMOUNT_NOT_POSITIVE'
  | 'INVALID_DECIMALS'
  | 'INVALID_ADDRESS'
  | 'INVALID_CONFIRMATIONS'
  | 'INVALID_TX_ID'
  | 'INVALID_BLOCK_NUMBER'
  | 'INVALID_BLOCK_RANGE'
  | 'AMOUNT_OUT_OF_RANGE';

export class ValidationError extends Error {
  readonly code: ValidationErrorCode;

  constructor(code: ValidationErrorCode, message: string) {
    super(message);
    this.name = 'ValidationError';
    this.code = code;
  }
}
