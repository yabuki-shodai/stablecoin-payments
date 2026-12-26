import type { PaymentParams } from './payment.ts';

export type VerificationParams = PaymentParams & { txId: string };

export type VerificationResult =
  | { status: 'verified'; eventIndex: number }
  | { status: 'pending' }
  | { status: 'failed'; reason: string };
