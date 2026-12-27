import type { PaymentParams } from './payment.ts';

export type FindPaymentParams = PaymentParams & {
  fromBlock: bigint;
  toBlock?: bigint;
};

export type FindPaymentResult = {
  txId: string;
  eventIndex: number;
  blockNumber: bigint;
  from: string;
};
