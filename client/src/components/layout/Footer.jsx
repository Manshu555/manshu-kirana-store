import { Link } from 'react-router';
import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { Clock, Mail, MapPin, Phone } from 'lucide-react';
import { Logo } from '../brand/Logo.jsx';
import { FacebookIcon, InstagramIcon, WhatsAppIcon, YoutubeIcon } from '../ui/SocialIcons.jsx';
import { formatDay, formatTime } from '../../i18n/formatters.js';
import { pick, useLocalized } from '../../i18n/localized.js';

/** Collapses identical consecutive days: "Mon–Sat 7 am – 10 pm". */
function summarizeHours(hours, lng, closedLabel) {
  const order = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const sorted = order.map((d) => hours.find((h) => h.day === d)).filter(Boolean);
  const groups = [];
  for (const h of sorted) {
    const text = h.closed ? closedLabel : `${formatTime(h.open, lng)} – ${formatTime(h.close, lng)}`;
    const last = groups[groups.length - 1];
    if (last && last.text === text) last.to = h.day;
    else groups.push({ from: h.day, to: h.day, text });
  }
  return groups.map((g) => ({
    days: g.from === g.to ? formatDay(g.from, lng) : `${formatDay(g.from, lng)}–${formatDay(g.to, lng)}`,
    text: g.text,
  }));
}

export function Footer() {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const l = useLocalized();
  const s = useSelector((st) => st.store.settings);
  const categories = useSelector((st) => st.catalog.categories.items);
  const social = [
    { href: s?.social?.instagram, Icon: InstagramIcon, label: 'Instagram' },
    { href: s?.social?.facebook, Icon: FacebookIcon, label: 'Facebook' },
    { href: s?.social?.youtube, Icon: YoutubeIcon, label: 'YouTube' },
  ].filter((x) => x.href);
  const wa = s?.whatsappNumber ? `https://wa.me/${s.whatsappNumber}` : null;
  const storeName = (s && pick(s, 'storeName', lng)) || t('appName');
  const tagline = s ? pick(s, 'tagline', lng) : '';
  const linkClass = 'inline-flex min-h-9 items-center text-brand-100/90 hover:text-white';

  return (
    <footer className="mt-12 bg-brand-900 text-brand-100">
      <div className="container-page grid gap-10 py-12 sm:grid-cols-2 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <Logo inverted />
          <p className="mt-4 max-w-sm text-sm leading-6 text-brand-100/90">
            {tagline ? `${tagline}. ` : ''}
            {t('footer.about')}
          </p>
          <div className="mt-5 flex items-center gap-2">
            {wa && (
              <a href={wa} target="_blank" rel="noopener noreferrer" aria-label={t('footer.whatsapp')} className="grid h-11 w-11 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20">
                <WhatsAppIcon className="h-5 w-5" />
              </a>
            )}
            {social.map(({ href, Icon, label }) => (
              <a key={label} href={href} target="_blank" rel="noopener noreferrer" aria-label={label} className="grid h-11 w-11 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20">
                <Icon className="h-5 w-5" />
              </a>
            ))}
          </div>
        </div>

        <div className="lg:col-span-3">
          <h3 className="text-base font-bold text-white">{t('footer.shop')}</h3>
          <ul className="mt-3 grid grid-cols-2 gap-x-4 text-sm lg:grid-cols-1">
            {categories.slice(0, 10).map((c) => (
              <li key={c.id}>
                <Link to={`/category/${c.slug}`} className={linkClass}>
                  {l(c)}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div className="lg:col-span-2">
          <h3 className="text-base font-bold text-white">{t('footer.help')}</h3>
          <ul className="mt-3 text-sm">
            {[
              ['/delivery-info', 'deliveryInfo'],
              ['/refund-policy', 'refunds'],
              ['/contact', 'support'],
              ['/about', 'aboutUs'],
              ['/terms', 'terms'],
              ['/privacy', 'privacy'],
            ].map(([href, key]) => (
              <li key={href}>
                <Link to={href} className={linkClass}>
                  {t(`footer.${key}`)}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div className="lg:col-span-3">
          <h3 className="text-base font-bold text-white">{t('footer.contact')}</h3>
          <ul className="mt-3 space-y-3 text-sm text-brand-100/90">
            {s?.address && (
              <li className="flex gap-2.5">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-leaf" aria-hidden="true" />
                <span>{s.address}{s.city ? `, ${s.city}` : ''}</span>
              </li>
            )}
            {s?.contactPhone && (
              <li className="flex gap-2.5">
                <Phone className="mt-0.5 h-4 w-4 shrink-0 text-leaf" aria-hidden="true" />
                <a href={`tel:${s.contactPhone.replace(/\s/g, '')}`} className="hover:text-white">{s.contactPhone}</a>
              </li>
            )}
            {s?.email && (
              <li className="flex gap-2.5">
                <Mail className="mt-0.5 h-4 w-4 shrink-0 text-leaf" aria-hidden="true" />
                <a href={`mailto:${s.email}`} className="break-all hover:text-white">{s.email}</a>
              </li>
            )}
            {s?.businessHours && (
              <li className="flex gap-2.5">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-leaf" aria-hidden="true" />
                <span>
                  {summarizeHours(s.businessHours, lng, t('footer.closed')).map((g) => (
                    <span key={g.days} className="block">
                      <span className="font-semibold text-white">{g.days}</span> {g.text}
                    </span>
                  ))}
                </span>
              </li>
            )}
          </ul>
        </div>
      </div>
      <div className="border-t border-white/10">
        <div className="container-page flex flex-col gap-2 py-5 text-sm text-brand-100/80 sm:flex-row sm:items-center sm:justify-between">
          <p>{t('footer.rights', { year: new Date().getFullYear(), name: storeName })}</p>
          <p>{t('footer.taxesNote')}</p>
        </div>
      </div>
    </footer>
  );
}
