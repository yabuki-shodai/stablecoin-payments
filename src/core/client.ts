import type { BalanceParams } from '../types/balance.ts';
import type { PaymentParams } from '../types/payment.ts';
import type { VerificationParams, VerificationResult } from '../types/verification.ts';

export abstract class BaseClient<Transaction> {
  abstract createPayment(params: PaymentParams): Promise<Transaction>;
  abstract getBalance(params: BalanceParams): Promise<string>;
  abstract verifyPayment(params: VerificationParams): Promise<VerificationResult>;
}
