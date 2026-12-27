import Image from 'next/image';
import { products, type Product, type Order } from '@/lib/products';

export function Artwork({ product }: { product: Product }) {
  return (
    <Image
      src={product.image}
      alt=""
      style={{ background: product.color }}
      width={832}
      height={624}
      unoptimized
      loading="eager"
    />
  );
}

type Props = {
  purchases: Order[];
  order?: Order;
  onSelect: (product: Product) => void;
};

export default function Gallery({ purchases, order, onSelect }: Props) {
  return (
    <div className="works">
      {products.map((art) => {
        const owned = purchases.some((o) => o.productId === art.id);
        const pending = order?.productId === art.id;
        return (
          <button
            className="work"
            key={art.id}
            aria-haspopup="dialog"
            disabled={!!order && !pending && !owned}
            onClick={() => onSelect(art)}
          >
            <Artwork product={art} />
            <span className="row">
              <strong>{art.name}</strong>
              {owned && <small>Purchased</small>}
              {pending && <small>Resume payment</small>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
