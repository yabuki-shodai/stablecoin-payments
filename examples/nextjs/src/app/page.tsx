'use client';

import { useEffect, useRef, useState } from 'react';
import Gallery, { Artwork } from '@/components/gallery';
import History, { readOrders, storageKey, type Orders } from '@/components/history';
import Payment from '@/components/payment';
import { merchant } from '@/lib/config';
import type { Product } from '@/lib/products';

export default function Home() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [panel, setPanel] = useState<Product | 'history' | null>(null);
  const [orders, setOrders] = useState<Orders>();
  const purchases = orders?.purchases.filter((o) => o.merchant === merchant);
  const product = panel === 'history' ? null : panel;
  const owned = purchases?.some((o) => o.productId === product?.id);

  useEffect(() => {
    function sync(event?: StorageEvent) {
      if (event?.key && event.key !== storageKey) return;
      try {
        setOrders(readOrders());
      } catch (error) {
        console.error(error);
        setOrders(undefined);
      }
    }
    if (!merchant) console.error('Check NEXT_PUBLIC_MERCHANT_ADDRESS');
    sync();
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  function open(next: Product | 'history') {
    setPanel(next);
    dialog.current?.showModal();
  }

  return (
    <main>
      <header>
        <h1 className="brand">
          <svg width="30" height="30" viewBox="0 0 34 34" aria-hidden="true">
            <rect width="34" height="34" rx="10" fill="currentColor" />
            <path
              d="M24 10H14a4 4 0 0 0 0 8h6a3 3 0 0 1 0 6H9M17 5v24"
              stroke="white"
              fill="none"
              strokeWidth="3"
            />
          </svg>
          Stablecoin Payments
        </h1>
        <button className="history" onClick={() => open('history')} aria-haspopup="dialog">
          Purchases
        </button>
      </header>
      <Gallery purchases={purchases ?? []} order={orders?.order} onSelect={open} />
      <dialog
        ref={dialog}
        className={owned ? 'preview' : undefined}
        aria-labelledby="title"
        onClose={() => setPanel(null)}
        closedby="any"
      >
        <div className="row">
          <h2 id="title">
            {panel === 'history' ? 'Purchases' : owned ? product?.name : 'Payment'}
          </h2>
          <button className="close" aria-label="Close" onClick={() => dialog.current?.close()}>
            ×
          </button>
        </div>
        {panel === 'history' && <History purchases={purchases} onSelect={open} />}
        {product && <Artwork product={product} />}
        <Payment
          key={orders?.order?.productId ?? product?.id}
          product={owned ? null : product}
          orders={orders}
          onChange={setOrders}
          onPaid={() => open('history')}
        />
      </dialog>
    </main>
  );
}
