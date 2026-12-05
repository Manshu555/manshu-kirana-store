import { Link } from 'react-router';
import { useSelector } from 'react-redux';
import { Clock, Mail, MapPin, Phone } from 'lucide-react';
import { Logo } from '../brand/Logo.jsx';
import { FacebookIcon, InstagramIcon, WhatsAppIcon, YoutubeIcon } from '../ui/SocialIcons.jsx';

const DAY_NAMES = { sun: 'Sun', mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat' };
const to12 = (t) => {
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h >= 12 ? 'PM' : 'AM'}`;
};

/** Collapses identical consecutive days: "Mon–Sat 7 AM – 10 PM". */
function summarizeHours(hours = []) {
  const order = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const sorted = order.map((d) => hours.find((h) => h.day === d)).filter(Boolean);
  const groups = [];
  for (const h of sorted) {
    const text = h.closed ? 'Closed' : `${to12(h.open)} – ${to12(h.close)}`;
    const last = groups[groups.length - 1];
    if (last && last.text === text) last.to = h.day;
    else groups.push({ from: h.day, to: h.day, text });
  }
  return groups.map((g) => ({ days: g.from === g.to ? DAY_NAMES[g.from] : `${DAY_NAMES[g.from]}–${DAY_NAMES[g.to]}`, text: g.text }));
}

export function Footer() {
  const s = useSelector((st) => st.store.settings);
  const categories = useSelector((st) => st.catalog.categories.items);
  const social = [
    { href: s?.social?.instagram, Icon: InstagramIcon, label: 'Instagram' },
    { href: s?.social?.facebook, Icon: FacebookIcon, label: 'Facebook' },
    { href: s?.social?.youtube, Icon: YoutubeIcon, label: 'YouTube' },
  ].filter((x) => x.href);
  const wa = s?.whatsappNumber ? `https://wa.me/${s.whatsappNumber}` : null;

  return (
    <footer className="mt-12 bg-brand-900 text-brand-100">
      <div className="container-page grid gap-10 py-12 sm:grid-cols-2 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <Logo inverted />
          <p className="mt-4 max-w-sm text-sm leading-6 text-brand-100/80">
            {s?.tagline || 'Fresh groceries from your neighbourhood store'}. A family-run kirana store bringing fresh
            produce, staples and daily essentials to your doorstep — at honest prices.
          </p>
          <div className="mt-5 flex items-center gap-2">
            {wa && (
              <a href={wa} target="_blank" rel="noopener noreferrer" aria-label="Chat with us on WhatsApp" className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20">
                <WhatsAppIcon className="h-[18px] w-[18px]" />
              </a>
            )}
            {social.map(({ href, Icon, label }) => (
              <a key={label} href={href} target="_blank" rel="noopener noreferrer" aria-label={label} className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20">
                <Icon className="h-[18px] w-[18px]" />
              </a>
            ))}
          </div>
        </div>

        <div className="lg:col-span-3">
          <h3 className="text-sm font-bold text-white">Shop</h3>
          <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm lg:grid-cols-1">
            {categories.slice(0, 10).map((c) => (
              <li key={c.id}>
                <Link to={`/category/${c.slug}`} className="text-brand-100/80 hover:text-white">
                  {c.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div className="lg:col-span-2">
          <h3 className="text-sm font-bold text-white">Help</h3>
          <ul className="mt-3 space-y-2 text-sm">
            {[
              ['/delivery-info', 'Delivery information'],
              ['/refund-policy', 'Cancellation & refunds'],
              ['/contact', 'Customer support'],
              ['/about', 'About us'],
              ['/terms', 'Terms & conditions'],
              ['/privacy', 'Privacy policy'],
            ].map(([href, label]) => (
              <li key={href}>
                <Link to={href} className="text-brand-100/80 hover:text-white">
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div className="lg:col-span-3">
          <h3 className="text-sm font-bold text-white">Visit or contact us</h3>
          <ul className="mt-3 space-y-3 text-sm text-brand-100/85">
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
                  {summarizeHours(s.businessHours).map((g) => (
                    <span key={g.days} className="block">
                      <span className="font-semibold text-white/90">{g.days}</span> {g.text}
                    </span>
                  ))}
                </span>
              </li>
            )}
          </ul>
        </div>
      </div>
      <div className="border-t border-white/10">
        <div className="container-page flex flex-col gap-2 py-5 text-xs text-brand-100/60 sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} {s?.storeName || 'Manshu Kirana Store'}. All rights reserved.</p>
          <p>Prices include all taxes. Product images are for representation only.</p>
        </div>
      </div>
    </footer>
  );
}
