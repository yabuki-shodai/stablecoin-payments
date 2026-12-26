import type { Token } from './token.ts';

export type PaymentParams = {
  to: string;
  token: Token;
  amount: string;
};
