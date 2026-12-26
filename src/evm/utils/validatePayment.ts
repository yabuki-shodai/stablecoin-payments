import { maxUint256 } from 'viem';
import { ValidationError } from '../../errors/validationError.ts';
import type { PaymentParams } from '../../types/payment.ts';
import { parsePaymentAmount } from '../../utils/parseAmount.ts';
import { validateAddress } from './validateAddress.ts';
import { validateToken } from './validateToken.ts';

export function validatePayment({ to, token, amount }: PaymentParams) {
  const recipient = validateAddress(to);
  const contract = validateToken(token);
  const units = parsePaymentAmount(amount, token.decimals);
  if (units > maxUint256) {
    throw new ValidationError('AMOUNT_OUT_OF_RANGE', 'Amount exceeds uint256');
  }
  return { recipient, contract, units };
}
