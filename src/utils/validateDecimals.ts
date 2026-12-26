export function validateDecimals(decimals: number): void {
  if (!Number.isSafeInteger(decimals) || decimals < 0 || decimals > 255) {
    throw new RangeError('Decimals must be an integer between 0 and 255');
  }
}
