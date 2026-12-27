import type { Address, Hash } from 'viem';
import { chain, merchant, tokens } from './config';

export const products = [
  {
    id: 'mount-fuji',
    name: 'Mount Fuji',
    color: '#e0f3e9',
  },
  {
    id: 'new-york',
    name: 'New York',
    color: '#e1effd',
  },
  {
    id: 'tokyo-night',
    name: 'Tokyo Night',
    color: '#ece8f7',
  },
  {
    id: 'ocean',
    name: 'Ocean',
    color: '#daf3f4',
  },
  {
    id: 'northern-lights',
    name: 'Northern Lights',
    color: '#dbeaf3',
  },
  {
    id: 'sunset',
    name: 'Sunset',
    color: '#ffebe1',
  },
].map((p) => ({ ...p, image: '/art/' + p.id + '.svg', price: { JPYC: '100', USDC: '1' } }));

export type Product = (typeof products)[number];

export const lifetime = 15 * 60 * 1000;
export type Currency = keyof typeof tokens;
export type Order = {
  id: string;
  productId: string;
  currency: Currency;
  amount: string;
  chainId: number;
  merchant: Address;
  status: 'waiting' | 'confirming' | 'paid';
  startBlock: string;
  txHash: Hash | null;
  eventIndex: number | null;
  createdAt: number;
  expiresAt: number;
  paidAt: number | null;
};

export function isPaymentUsed(orders: Order[], hash: Hash, index: number) {
  return orders.some(
    (o) => o.txHash?.toLowerCase() === hash.toLowerCase() && o.eventIndex === index,
  );
}

export function startOrder(product: Product, currency: Currency, block: bigint): Order {
  if (!merchant) throw new Error('Missing merchant');
  const createdAt = Date.now();
  return {
    id: crypto.randomUUID(),
    productId: product.id,
    currency,
    amount: product.price[currency],
    chainId: chain.id,
    merchant,
    status: 'waiting',
    startBlock: block.toString(),
    txHash: null,
    eventIndex: null,
    createdAt,
    expiresAt: createdAt + lifetime,
    paidAt: null,
  };
}
