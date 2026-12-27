import type { Token } from './token.ts';

export type FindTransfersParams = {
  token: Token;
  from?: string;
  to?: string;
  amount?: string;
  fromBlock: bigint;
  toBlock?: bigint;
};

export type Transfer = {
  txId: string;
  eventIndex: number;
  blockNumber: bigint;
  blockHash: string;
  from: string;
  to: string;
  amount: string;
  token: Token;
};
