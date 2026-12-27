import Image from 'next/image';
import { isAddress, isHash } from 'viem';
import { chain, merchant, tokens } from '@/lib/config';
import { products, lifetime, isPaymentUsed, type Order, type Product } from '@/lib/products';

type Props = { purchases?: Order[]; onSelect: (product: Product) => void };

export default function History({ purchases, onSelect }: Props) {
  if (!purchases) return <p>Unable to load purchases.</p>;
  if (!purchases.length) return <p>No purchases yet.</p>;
  return purchases.map((item) => {
    const art = products.find((p) => p.id === item.productId)!;
    return (
      <button className="item" key={item.id} onClick={() => onSelect(art)}>
        <Image width={72} height={54} unoptimized src={art.image} alt="" />
        <span>
          <strong>{art.name}</strong>
          <small>
            {new Date(item.paidAt ?? item.createdAt).toLocaleDateString('en-US', {
              dateStyle: 'medium',
            })}{' '}
            · {item.amount} {item.currency}
          </small>
        </span>
      </button>
    );
  });
}

export const storageKey = `stablecoin-payments:orders:v1:${chain.id}`;
export type Orders = { order?: Order; purchases: Order[] };

export function readOrders(): Orders {
  const stored: Order[] = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
  if (!Array.isArray(stored)) throw new Error('Invalid order history');
  const purchases: Order[] = [];
  let order: Order | undefined;
  for (const item of stored) {
    // 旧版で保存されたキャンセル・期限切れ・失敗などの注文は読み飛ばします。
    if (!['paid', 'waiting', 'confirming'].includes(item.status)) continue;
    const product = products.find((p) => p.id === item.productId);
    const { currency, txHash, eventIndex } = item;
    if (
      !product ||
      !Object.hasOwn(tokens, currency) ||
      product.price[currency] !== item.amount ||
      item.chainId !== chain.id ||
      !isAddress(item.merchant)
    )
      throw new Error('Invalid order');

    if (item.status === 'paid') {
      if (
        !txHash ||
        !isHash(txHash) ||
        eventIndex === null ||
        !Number.isSafeInteger(eventIndex) ||
        eventIndex < 0 ||
        !Number.isSafeInteger(item.paidAt) ||
        isPaymentUsed(purchases, txHash, eventIndex)
      )
        throw new Error('Invalid purchase');
      purchases.push(item);
    } else {
      if (
        order ||
        !item.id ||
        !/^\d{1,20}$/.test(item.startBlock) ||
        !Number.isSafeInteger(item.createdAt) ||
        item.expiresAt !== item.createdAt + lifetime ||
        (item.status === 'waiting' ? txHash !== null : !txHash || !isHash(txHash))
      )
        throw new Error('Invalid pending order');
      order = item;
    }
  }
  return { order, purchases };
}

// 別タブで更新済みの注文を上書きしないよう、読み取りから保存までをロックします。
export function saveOrder(previous: Order | undefined, next: Order | null): Promise<Orders> {
  return navigator.locks.request(storageKey, () => {
    const { order, purchases } = readOrders();
    if (order?.id !== previous?.id || order?.status !== previous?.status)
      throw new Error('Order changed');
    if (next && next.merchant !== merchant) throw new Error('Merchant changed');
    if (
      next?.txHash &&
      next.eventIndex !== null &&
      isPaymentUsed(purchases, next.txHash, next.eventIndex)
    )
      throw new Error('Payment already used');
    localStorage.setItem(storageKey, JSON.stringify(next ? [next, ...purchases] : purchases));
    if (next?.status === 'paid') return { purchases: [next, ...purchases] };
    return { order: next ?? undefined, purchases };
  });
}
