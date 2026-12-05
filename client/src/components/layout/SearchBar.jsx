import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { LoaderCircle, Search, X } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import { get } from '../../api/client.js';
import { useDebounce } from '../../hooks/useDebounce.js';
import { CategoryIcon } from '../ui/CategoryIcon.jsx';
import { ProductImage } from '../product/ProductImage.jsx';
import { cn, formatPrice } from '../../utils/format.js';
import { useLocalized } from '../../i18n/localized.js';
import { VoiceSearchButton } from '../../accessibility/VoiceSearchButton.jsx';


export function SearchBar({ className, autoFocus = false }) {
  const navigate = useNavigate();
  const { t } = useTranslation('catalog');
  const l = useLocalized();
  const terms = t('searchBox.terms', { returnObjects: true });
  const [params] = useSearchParams();
  const [query, setQuery] = useState(params.get('q') || '');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [state, setState] = useState({ status: 'idle', data: null });
  const [ph, setPh] = useState(0);
  const debounced = useDebounce(query.trim(), 180);
  const boxRef = useRef(null);
  const inputRef = useRef(null);
  const listId = useId();

  useEffect(() => {
    const t = setInterval(() => setPh((i) => i + 1), 2800);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!debounced) {
      setState({ status: 'idle', data: null });
      return undefined;
    }
    const ctrl = new AbortController();
    setState((s) => ({ ...s, status: 'loading' }));
    get('/search/suggest', { params: { q: debounced }, signal: ctrl.signal })
      .then((data) => setState({ status: 'done', data }))
      .catch((e) => {
        if (e.name !== 'CanceledError' && e.message !== 'canceled') setState({ status: 'error', data: null });
      });
    return () => ctrl.abort();
  }, [debounced]);

  useEffect(() => {
    const onDoc = (e) => !boxRef.current?.contains(e.target) && setOpen(false);
    document.addEventListener('pointerdown', onDoc);
    return () => document.removeEventListener('pointerdown', onDoc);
  }, []);

  const options = [
    ...(state.data?.categories || []).map((c) => ({ type: 'category', key: `c-${c.id}`, href: `/category/${c.slug}`, item: c })),
    ...(state.data?.products || []).map((p) => ({ type: 'product', key: `p-${p.id}`, href: `/product/${p.slug}`, item: p })),
  ];

  const go = (href) => {
    setOpen(false);
    setActive(-1);
    inputRef.current?.blur();
    navigate(href);
  };

  const submit = (e) => {
    e.preventDefault();
    if (active >= 0 && options[active]) return go(options[active].href);
    const q = query.trim();
    if (q) go(`/search?q=${encodeURIComponent(q)}`);
  };

  const onKeyDown = (e) => {
    if (!open || !options.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => (i + 1) % options.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => (i <= 0 ? options.length - 1 : i - 1));
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  const showPanel = open && debounced;

  return (
    <div ref={boxRef} className={cn('relative', className)}>
      <form role="search" onSubmit={submit} className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-ink-400" aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          value={query}
          autoFocus={autoFocus}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder={t('searchBox.placeholder', { term: Array.isArray(terms) ? terms[ph % terms.length] : '' })}
          aria-label={t('searchBox.aria')}
          role="combobox"
          aria-expanded={Boolean(showPanel)}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          className="h-12 w-full rounded-xl border border-ink-300 bg-ink-100/50 pl-10 pr-24 text-base text-ink-900 placeholder:text-ink-500 transition focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-brand-100 [&::-webkit-search-cancel-button]:hidden"
        />
        <div className="absolute right-0.5 top-1/2 flex -translate-y-1/2 items-center">
          {state.status === 'loading' ? (
            <LoaderCircle className="mr-2 h-4 w-4 animate-spin text-ink-400" aria-hidden="true" />
          ) : (
            query && (
              <button type="button" onClick={() => { setQuery(''); inputRef.current?.focus(); }} className="grid h-11 w-11 place-items-center rounded-full text-ink-500 hover:bg-ink-100" aria-label={t('searchBox.clear')}>
                <X className="h-4 w-4" />
              </button>
            )
          )}
          <VoiceSearchButton
            onFocusInput={() => inputRef.current?.focus()}
            onTranscript={(txt, { final }) => {
              setQuery(txt);
              setOpen(true);
              if (final && txt) go(`/search?q=${encodeURIComponent(txt)}`);
            }}
          />
        </div>
      </form>

      {showPanel && (
        <div className="absolute inset-x-0 top-full z-50 mt-2 animate-pop overflow-hidden rounded-2xl border border-ink-100 bg-white shadow-[var(--shadow-pop)]">
          {state.status === 'done' && state.data?.correctedQuery && options.length > 0 && (
            <p className="border-b border-ink-100 px-4 py-2 text-sm text-ink-700">
              <Trans t={t} i18nKey="searchBox.showingFor" values={{ q: state.data.correctedQuery }} components={{ b: <span className="font-semibold text-ink-900" /> }} />
            </p>
          )}
          <ul id={listId} role="listbox" className="max-h-[60vh] overflow-y-auto py-1.5">
            {options.map((o, i) => (
              <li key={o.key} id={`${listId}-${i}`} role="option" aria-selected={active === i}>
                <button
                  type="button"
                  onMouseEnter={() => setActive(i)}
                  onClick={() => go(o.href)}
                  className={cn('flex min-h-12 w-full items-center gap-3 px-3.5 py-2 text-left', active === i && 'bg-brand-50')}
                >
                  {o.type === 'category' ? (
                    <>
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-brand-700" style={{ background: o.item.color }}>
                        <CategoryIcon name={o.item.icon} className="h-5 w-5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">{l(o.item)}</span>
                        <span className="text-xs text-ink-500">{t('searchBox.categoryLabel')}</span>
                      </span>
                    </>
                  ) : (
                    <>
                      <ProductImage src={o.item.image} alt="" size="sm" className="h-10 w-10 shrink-0 rounded-lg" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">{l(o.item)}</span>
                        <span className="text-xs text-ink-500">{o.item.brand}</span>
                      </span>
                      {o.item.fromPrice != null && (
                        <span className="text-sm font-semibold text-ink-700 tabular">{formatPrice(o.item.fromPrice)}</span>
                      )}
                    </>
                  )}
                </button>
              </li>
            ))}
          </ul>
          {state.status === 'done' && options.length === 0 && (
            <p className="px-4 py-5 text-center text-sm text-ink-500">{t('searchBox.noMatches', { q: debounced })}</p>
          )}
          {state.status === 'error' && <p className="px-4 py-5 text-center text-sm text-red-700">{t('searchBox.error')}</p>}
          <button
            type="button"
            onClick={() => go(`/search?q=${encodeURIComponent(debounced)}`)}
            className="flex min-h-12 w-full items-center gap-2 border-t border-ink-100 px-4 py-3 text-sm font-semibold text-brand-700 hover:bg-brand-50"
          >
            <Search className="h-4 w-4" aria-hidden="true" /> {t('searchBox.seeAll', { q: debounced })}
          </button>
        </div>
      )}
    </div>
  );
}
