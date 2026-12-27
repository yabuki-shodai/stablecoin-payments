import type {
  BalanceParams,
  FindPaymentParams,
  FindPaymentResult,
  PaymentParams,
  VerificationParams,
  VerificationResult,
} from '../types/index.ts';

export abstract class BaseClient<Transaction> {
  abstract createPayment(params: PaymentParams): Promise<Transaction>;
  abstract getBalance(params: BalanceParams): Promise<string>;
  abstract verifyPayment(params: VerificationParams): Promise<VerificationResult>;
  abstract findPayment(params: FindPaymentParams): Promise<FindPaymentResult | null>;
}
