import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useEffectEvent, useState } from 'react';
import { chain, isMainnet, merchant } from '@/lib/config';
import { checkPayment, createPaymentUri, latestBlock } from '@/lib/payment';
import { startOrder, type Currency, type Order, type Product } from '@/lib/products';
import { saveOrder, type Orders } from './history';

const messages = {
  failed: 'Payment failed.',
  expired: 'Payment expired.',
};

type Props = {
  product: Product | null;
  orders?: Orders;
  onChange: (orders: Orders) => void;
  onPaid: () => void;
};

export default function Payment({ product, orders, onChange, onPaid }: Props) {
  const order = orders?.order;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const showHistory = useEffectEvent(onPaid);

  async function select(currency?: Currency) {
    if (!product) return;
    setBusy(true);
    try {
      const next = currency ? startOrder(product, currency, await latestBlock()) : null;
      onChange(await saveOrder(order, next));
      setMessage('');
    } catch (error) {
      console.error(error);
      setMessage('Unable to update payment.');
    } finally {
      setBusy(false);
    }
  }

  // ダイアログを閉じても、注文がある間は入金を確認します。
  useEffect(() => {
    if (!orders || !order || order.merchant !== merchant) return;
    let stopped = false;
    const poll = async () => {
      try {
        const next = await checkPayment(order, orders.purchases);
        if (stopped) return;
        if (next) {
          const failed = next.status === 'failed' || next.status === 'expired';
          const updated = await saveOrder(order, failed ? null : next);
          if (stopped) return;
          onChange(updated);
          setMessage(failed ? messages[next.status] : '');
          if (next.status === 'paid') showHistory();
          return;
        }
        setMessage('');
      } catch (error) {
        if (stopped) return;
        console.error(error);
        setMessage('Connection failed. Retrying…');
      }
      timer = setTimeout(poll, 5000);
    };
    let timer = setTimeout(poll, 0);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [order, orders, onChange]);

  if (!product) return null;
  if (order && order.productId !== product.id) return <p>Another payment is in progress.</p>;

  return (
    <section>
      <h3>{product.name}</h3>
      <p>{chain.name} · Gas fees not included</p>
      {isMainnet && <p className="warning">This payment uses real funds.</p>}
      {!order ? (
        <div className="options" role="group" aria-label="Payment currency">
          {(['JPYC', 'USDC'] as const).map((currency) => (
            <button
              key={currency}
              disabled={busy || !orders || !merchant}
              onClick={() => select(currency)}
            >
              {product.price[currency]} {currency}
            </button>
          ))}
        </div>
      ) : (
        <>
          <PaymentCode key={order.id} order={order} />
          {(!order.txHash || order.merchant !== merchant) && (
            <button className="cancel" disabled={busy} onClick={() => select()}>
              Cancel
            </button>
          )}
        </>
      )}
      {message && (
        <p className="warning" role="status">
          {message}
        </p>
      )}
    </section>
  );
}

function PaymentCode({ order }: { order: Order }) {
  const [expired, setExpired] = useState(() => Date.now() >= order.expiresAt);
  useEffect(() => {
    const timer = setTimeout(() => setExpired(true), order.expiresAt - Date.now());
    return () => clearTimeout(timer);
  }, [order.expiresAt]);

  if (order.merchant !== merchant) return <p>The recipient address has changed.</p>;
  if (order.txHash) return <p role="status">Payment detected. Waiting for confirmation.</p>;
  if (expired) return <p role="status">Payment expired.</p>;
  return (
    <>
      <strong>
        {order.amount} {order.currency}
      </strong>
      <QRCodeSVG
        className="qr"
        size={220}
        marginSize={4}
        title="Scan with your wallet to pay"
        value={createPaymentUri(order)}
      />
      <p role="status">
        Awaiting payment · Expires at {new Date(order.expiresAt).toLocaleTimeString('en-US')}
      </p>
      <details>
        <summary>Recipient address</summary>
        <code>{order.merchant}</code>
      </details>
    </>
  );
}
