import { useEffect, useState } from 'react';
import { stockFeed } from './stockFeed.js';

/**
 * Latest stock per variant of one product, from the live feed (socket, or polling while offline).
 * Starts empty and is cleared whenever `productId` or `resetKey` (e.g. the freshly fetched product)
 * changes, so values from an earlier page never override a newer fetch.
 * @returns {Record<string, {stock: number, status: string}>}
 */
export function useLiveStock(productId, resetKey) {
  const [live, setLive] = useState({});
  useEffect(() => {
    setLive({});
    if (!productId) return undefined;
    return stockFeed().subscribe(productId, (updates) =>
      setLive((prev) => {
        const next = { ...prev };
        for (const u of updates) next[u.variantId] = { stock: u.stock, status: u.status };
        return next;
      }),
    );
  }, [productId, resetKey]);
  return live;
}
