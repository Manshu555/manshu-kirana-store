import { useCallback, useEffect, useRef, useState } from 'react';
import { get } from '../../api/client.js';

const PAGE_SIZE = 24;

/**
 * Infinite product listing. Resets when `params` change (compared by value)
 * and appends pages on loadMore().
 */
export function useProductListing(params, { enabled = true } = {}) {
  const key = JSON.stringify(params);
  const [state, setState] = useState({
    status: enabled ? 'loading' : 'idle',
    items: [],
    page: 0,
    totalPages: 0,
    total: 0,
    facets: null,
    category: null,
    search: null,
    sort: null,
    error: null,
    loadingMore: false,
    loadMoreError: null,
  });
  const reqId = useRef(0);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!enabled) return undefined;
    const id = ++reqId.current;
    const ctrl = new AbortController();
    setState((s) => ({ ...s, status: 'loading', error: null, loadMoreError: null }));
    get('/products', { params: { ...JSON.parse(key), page: 1, limit: PAGE_SIZE }, signal: ctrl.signal })
      .then((d) => {
        if (id !== reqId.current) return;
        setState({
          status: 'succeeded',
          items: d.items,
          page: 1,
          totalPages: d.totalPages,
          total: d.total,
          facets: d.facets,
          category: d.category,
          search: d.search,
          sort: d.sort,
          error: null,
          loadingMore: false,
          loadMoreError: null,
        });
      })
      .catch((e) => {
        if (id !== reqId.current || e.message === 'canceled') return;
        setState((s) => ({ ...s, status: 'failed', error: e.message }));
      });
    return () => ctrl.abort();
  }, [key, enabled, reload]);

  // Mirror state in a ref so loadMore can decide without side effects inside setState
  const stateRef = useRef(state);
  stateRef.current = state;

  const loadMore = useCallback(() => {
    const s = stateRef.current;
    if (s.status !== 'succeeded' || s.loadingMore || s.page >= s.totalPages) return;
    const id = reqId.current;
    const next = s.page + 1;
    stateRef.current = { ...s, loadingMore: true };
    setState((cur) => ({ ...cur, loadingMore: true, loadMoreError: null }));
    get('/products', { params: { ...JSON.parse(key), page: next, limit: PAGE_SIZE } })
      .then((d) => {
        if (id !== reqId.current) return;
        setState((cur) => {
          const seen = new Set(cur.items.map((p) => p.id));
          return {
            ...cur,
            items: [...cur.items, ...d.items.filter((p) => !seen.has(p.id))],
            page: next,
            totalPages: d.totalPages,
            total: d.total,
            loadingMore: false,
          };
        });
      })
      .catch((e) => {
        if (id !== reqId.current) return;
        setState((cur) => ({ ...cur, loadingMore: false, loadMoreError: e.message }));
      });
  }, [key]);

  const retry = useCallback(() => setReload((n) => n + 1), []);

  return { ...state, hasMore: state.status === 'succeeded' && state.page < state.totalPages, loadMore, retry };
}
