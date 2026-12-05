import { useEffect } from 'react';
import { Link } from 'react-router';
import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { formatPrice } from '../../utils/format.js';
import { formatWindow } from '../../i18n/formatters.js';
import { pick } from '../../i18n/localized.js';

const Section = ({ title, children }) => (
  <section className="mt-6">
    <h2 className="text-lg font-bold">{title}</h2>
    <div className="mt-2 space-y-2 text-base leading-7 text-ink-700">{children}</div>
  </section>
);

function pages(s, t, lng) {
  const name = (s && pick(s, 'storeName', lng)) || t('common:appName');
  const phone = s?.contactPhone || t('refund.phoneFallback');
  const note = <p className="text-sm text-ink-500">{t('templateNote')}</p>;
  const link = 'font-semibold text-brand-700 underline-offset-2 hover:underline';
  return {
    about: {
      title: t('about.title', { name }),
      body: (
        <>
          <p className="text-base leading-7 text-ink-700">{t('about.intro', { name })}</p>
          <Section title={t('about.promiseTitle')}>
            <ul className="list-disc space-y-1 pl-5">
              {t('about.promises', { returnObjects: true }).map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </Section>
        </>
      ),
    },
    contact: {
      title: t('contact.title'),
      body: (
        <>
          <p className="text-base leading-7 text-ink-700">{t('contact.intro')}</p>
          <Section title={t('contact.reach')}>
            <ul className="space-y-1">
              {s?.contactPhone && (
                <li>
                  {t('contact.phone')}: <a className={link} href={`tel:${s.contactPhone.replace(/\s/g, '')}`}>{s.contactPhone}</a>
                </li>
              )}
              {s?.whatsappNumber && (
                <li>
                  {t('contact.whatsapp')}: <a className={link} href={`https://wa.me/${s.whatsappNumber}`} target="_blank" rel="noopener noreferrer">{t('contact.chat')}</a>
                </li>
              )}
              {s?.email && (
                <li>
                  {t('contact.email')}: <a className={link} href={`mailto:${s.email}`}>{s.email}</a>
                </li>
              )}
              {s?.address && (
                <li>
                  {t('contact.store')}: {s.address}
                  {s.city ? `, ${s.city}` : ''}
                </li>
              )}
            </ul>
          </Section>
          <Section title={t('contact.hoursTitle')}>
            <p>{t('contact.hours')}</p>
          </Section>
        </>
      ),
    },
    'delivery-info': {
      title: t('delivery.title'),
      body: (
        <>
          <Section title={t('delivery.whereTitle')}>
            <p>{t('delivery.where')}</p>
            <div className="flex flex-wrap gap-1.5">
              {(s?.deliveryAreas || []).map((a) => (
                <span key={a.pincode} className="rounded-full bg-brand-50 px-3 py-1 text-sm font-medium text-brand-800">
                  {a.pincode} · {a.area}
                </span>
              ))}
            </div>
          </Section>
          <Section title={t('delivery.chargesTitle')}>
            <ul className="list-disc space-y-1 pl-5">
              <li>{t('delivery.fee', { fee: s ? formatPrice(s.deliveryFee) : '—' })}</li>
              <li>{t('delivery.freeAbove', { amount: s ? formatPrice(s.freeDeliveryAbove) : '—' })}</li>
              <li>{t('delivery.minimum', { amount: s ? formatPrice(s.minOrderAmount) : '—' })}</li>
            </ul>
          </Section>
          <Section title={t('delivery.slotsTitle')}>
            <p>{t('delivery.slots')}</p>
            <ul className="list-disc space-y-1 pl-5">
              {(s?.deliveryWindows || []).map((w) => (
                <li key={w.id}>{formatWindow(w, lng)}</li>
              ))}
            </ul>
          </Section>
          {s?.pickupEnabled && (
            <Section title={t('delivery.pickupTitle')}>
              <p>{pick(s, 'pickupInstructions', lng)}</p>
              {s.pickupAddress && <p className="font-medium">{s.pickupAddress}</p>}
            </Section>
          )}
        </>
      ),
    },
    'refund-policy': {
      title: t('refund.title'),
      body: (
        <>
          <Section title={t('refund.cancelTitle')}>
            <p>{t('refund.cancel', { phone })}</p>
          </Section>
          <Section title={t('refund.onlineTitle')}>
            <p>{t('refund.online')}</p>
          </Section>
          <Section title={t('refund.codTitle')}>
            <p>{t('refund.cod')}</p>
          </Section>
          <Section title={t('refund.damagedTitle')}>
            <p>{t('refund.damaged')}</p>
          </Section>
        </>
      ),
    },
    terms: {
      title: t('terms.title'),
      body: (
        <>
          {note}
          {['orders', 'prices', 'delivery', 'accounts'].map((k) => (
            <Section key={k} title={t(`terms.${k}Title`)}>
              <p>{t(`terms.${k}`)}</p>
            </Section>
          ))}
        </>
      ),
    },
    privacy: {
      title: t('privacy.title'),
      body: (
        <>
          {note}
          {['collect', 'payments', 'whatsapp', 'choices'].map((k) => (
            <Section key={k} title={t(`privacy.${k}Title`)}>
              <p>{t(`privacy.${k}`, { phone })}</p>
            </Section>
          ))}
        </>
      ),
    },
  };
}

export default function ContentPage({ page }) {
  const { t, i18n } = useTranslation('content');
  const settings = useSelector((s) => s.store.settings);
  const content = pages(settings, t, i18n.language)[page];
  useEffect(() => {
    document.title = t('common:pageTitle', { title: content.title });
  }, [content.title, t]);
  return (
    <div className="container-page py-6">
      <nav aria-label={t('product:breadcrumb')} className="text-sm text-ink-500">
        <Link to="/" className="hover:text-brand-700">{t('common:home')}</Link>
        <span className="mx-1.5" aria-hidden="true">/</span>
        <span className="text-ink-700">{content.title}</span>
      </nav>
      <article className="mt-4 max-w-3xl rounded-3xl bg-white p-6 shadow-[var(--shadow-card)] sm:p-10">
        <h1 className="text-2xl font-extrabold sm:text-3xl">{content.title}</h1>
        <div className="mt-4">{content.body}</div>
      </article>
    </div>
  );
}
