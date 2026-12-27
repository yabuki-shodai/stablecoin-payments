import type {
  BalanceParams,
  FindTransfersParams,
  PaymentParams,
  Transfer,
} from '../types/index.ts';

export abstract class BaseClient<Transaction> {
  abstract createPayment(params: PaymentParams): Promise<Transaction>;
  abstract getBalance(params: BalanceParams): Promise<string>;
  abstract findTransfers(params: FindTransfersParams): Promise<Transfer[]>;
}
