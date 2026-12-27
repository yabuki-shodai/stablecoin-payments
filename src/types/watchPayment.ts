import type { PaymentParams } from './payment.ts';

export type WatchedPayment = { txId: `0x${string}`; eventIndex: number; blockNumber: bigint };

export type WatchPaymentParams = PaymentParams & {
  /** First block to search, inclusive. */
  fromBlock: bigint;
  pollingInterval?: number;
  onPayment: (payment: WatchedPayment) => void | Promise<void>;
  onError: (error: unknown) => void;
};
