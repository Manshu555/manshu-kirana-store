import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { ProductImage } from '../product/ProductImage.jsx';
import { cn } from '../../utils/format.js';

const THEMES = {
  green: {
    bg: 'bg-[radial-gradient(120%_120%_at_0%_0%,#2a9a4b_0%,#176b2e_55%,#0f3f1d_100%)]',
    text: 'text-white',
    sub: 'text-brand-100',
    eyebrow: 'bg-white/15 text-white',
    cta: 'bg-white text-brand-800 hover:bg-brand-50',
    blob: 'bg-leaf/25',
  },
  saffron: {
    bg: 'bg-[radial-gradient(120%_120%_at_0%_0%,#fff1cf_0%,#ffe2a1_55%,#f9c86a_100%)]',
    text: 'text-ink-900',
    sub: 'text-ink-700',
    eyebrow: 'bg-white/70 text-saffron-700',
    cta: 'bg-ink-900 text-white hover:bg-ink-700',
    blob: 'bg-white/45',
  },
  leaf: {
    bg: 'bg-[radial-gradient(120%_120%_at_0%_0%,#f4fbef_0%,#dcf2cf_55%,#b9e3a2_100%)]',
    text: 'text-brand-900',
    sub: 'text-brand-800/80',
    eyebrow: 'bg-white/70 text-brand-700',
    cta: 'bg-brand-600 text-white hover:bg-brand-700',
    blob: 'bg-white/50',
  },
  cream: {
    bg: 'bg-[#fbf6ec]',
    text: 'text-ink-900',
    sub: 'text-ink-700',
    eyebrow: 'bg-white text-brand-700',
    cta: 'bg-brand-600 text-white hover:bg-brand-700',
    blob: 'bg-brand-100/60',
  },
};

function BannerArt({ products, blob }) {
  const shown = products.slice(0, 3);
  if (!shown.length) return null;
  const positions = [
    'right-[30%] top-[16%] h-[58%] rotate-[-6deg]',
    'right-[6%] top-[8%] h-[46%] rotate-[5deg]',
    'right-[10%] bottom-[8%] h-[40%] rotate-[-2deg]',
  ];
  return (
    <div className="pointer-events-none absolute inset-y-0 right-0 hidden w-1/2 sm:block" aria-hidden="true">
      <div className={cn('absolute right-[8%] top-1/2 aspect-square h-[120%] -translate-y-1/2 rounded-full', blob)} />
      {shown.map((p, i) => (
        <div key={p.id} className={cn('absolute aspect-square overflow-hidden rounded-3xl bg-white shadow-[var(--shadow-lift)]', positions[i])}>
          <ProductImage src={p.image} alt="" tint="#ffffff" className="h-full w-full" />
        </div>
      ))}
    </div>
  );
}

export function HeroCarousel({ banners, artFor }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const trackRef = useRef(null);
  const count = banners.length;

  const goTo = useCallback(
    (i) => {
      const next = (i + count) % count;
      setIndex(next);
      const el = trackRef.current;
      if (el) el.scrollTo({ left: next * el.clientWidth, behavior: 'smooth' });
    },
    [count],
  );

  useEffect(() => {
    if (paused || count < 2) return undefined;
    const t = setInterval(() => {
      // Don't rotate behind an open dialog/drawer or in a background tab
      if (document.hidden || document.body.style.overflow === 'hidden') return;
      goTo(index + 1);
    }, 6000);
    return () => clearInterval(t);
  }, [index, paused, count, goTo]);

  const onScroll = () => {
    const el = trackRef.current;
    if (!el) return;
    const i = Math.round(el.scrollLeft / el.clientWidth);
    if (i !== index) setIndex(i);
  };

  if (!count) return null;

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Offers and promotions"
      className="relative"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      <div ref={trackRef} onScroll={onScroll} className="scrollbar-none flex snap-x snap-mandatory overflow-x-auto rounded-3xl">
        {banners.map((b, i) => {
          const t = THEMES[b.theme] || THEMES.green;
          return (
            <div
              key={b.id}
              role="group"
              aria-roledescription="slide"
              aria-label={`${i + 1} of ${count}`}
              className={cn('relative w-full shrink-0 snap-center overflow-hidden', t.bg)}
            >
              <BannerArt products={artFor(b)} blob={t.blob} />
              <div className="relative flex min-h-[220px] flex-col justify-center px-6 py-8 sm:min-h-[280px] sm:w-[58%] sm:px-10 lg:min-h-[320px] lg:px-14">
                {b.eyebrow && (
                  <span className={cn('w-fit rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wider', t.eyebrow)}>{b.eyebrow}</span>
                )}
                <h2 className={cn('mt-3 text-2xl font-extrabold leading-tight sm:text-3xl lg:text-[40px] lg:leading-[1.1]', t.text)}>{b.title}</h2>
                {b.subtitle && <p className={cn('mt-3 max-w-md text-sm sm:text-base', t.sub)}>{b.subtitle}</p>}
                <Link
                  to={b.ctaLink || '/products'}
                  className={cn('mt-6 inline-flex w-fit items-center gap-2 rounded-xl px-5 py-3 text-sm font-bold shadow-sm transition', t.cta)}
                >
                  {b.ctaLabel || 'Shop now'} <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            </div>
          );
        })}
      </div>

      {count > 1 && (
        <>
          <button onClick={() => goTo(index - 1)} className="absolute left-3 top-1/2 hidden h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-ink-900 shadow-md transition hover:bg-white md:grid" aria-label="Previous offer">
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button onClick={() => goTo(index + 1)} className="absolute right-3 top-1/2 hidden h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-ink-900 shadow-md transition hover:bg-white md:grid" aria-label="Next offer">
            <ChevronRight className="h-5 w-5" />
          </button>
          <div className="mt-3 flex justify-center gap-1.5">
            {banners.map((b, i) => (
              <button
                key={b.id}
                onClick={() => goTo(i)}
                aria-label={`Go to offer ${i + 1}`}
                aria-current={i === index}
                className={cn('h-1.5 rounded-full transition-all', i === index ? 'w-6 bg-brand-600' : 'w-1.5 bg-ink-300 hover:bg-ink-400')}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
