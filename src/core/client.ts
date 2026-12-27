import type {
  BalanceParams,
  PaymentParams,
  VerificationParams,
  VerificationResult,
  WatchPaymentParams,
} from '../types/index.ts';

export abstract class BaseClient<Transaction> {
  abstract createPayment(params: PaymentParams): Promise<Transaction>;
  abstract getBalance(params: BalanceParams): Promise<string>;
  abstract watchPayment(params: WatchPaymentParams): () => void;
  abstract verifyPayment(params: VerificationParams): Promise<VerificationResult>;
}
