import { useEffect } from 'react';
import { Link } from 'react-router';
import { useSelector } from 'react-redux';
import { formatPrice } from '../../utils/format.js';

const Section = ({ title, children }) => (
  <section className="mt-6">
    <h2 className="text-lg font-bold">{title}</h2>
    <div className="mt-2 space-y-2 text-[15px] leading-7 text-ink-700">{children}</div>
  </section>
);

function pages(s) {
  const name = s?.storeName || 'Manshu Kirana Store';
  const phone = s?.contactPhone || 'the store phone number';
  return {
    about: {
      title: `About ${name}`,
      body: (
        <>
          <p className="text-[15px] leading-7 text-ink-700">
            {name} is a neighbourhood kirana store. We stock fresh fruits and vegetables, dairy, staples, snacks and
            household essentials, and now bring them to your door with the same care you get at our counter.
          </p>
          <Section title="What we promise">
            <ul className="list-disc space-y-1 pl-5">
              <li>Fresh produce sorted by hand every morning.</li>
              <li>Prices at or below MRP — the amount you see is the amount you pay.</li>
              <li>Real stock levels: if something is out of stock, we tell you before you order.</li>
              <li>A real person at the store if anything goes wrong.</li>
            </ul>
          </Section>
        </>
      ),
    },
    contact: {
      title: 'Customer support',
      body: (
        <>
          <p className="text-[15px] leading-7 text-ink-700">We’re happy to help with orders, deliveries, refunds and product questions.</p>
          <Section title="Reach us">
            <ul className="space-y-1">
              {s?.contactPhone && <li>Phone: <a className="font-semibold text-brand-700" href={`tel:${s.contactPhone.replace(/\s/g, '')}`}>{s.contactPhone}</a></li>}
              {s?.whatsappNumber && <li>WhatsApp: <a className="font-semibold text-brand-700" href={`https://wa.me/${s.whatsappNumber}`} target="_blank" rel="noopener noreferrer">Chat with the store</a></li>}
              {s?.email && <li>Email: <a className="font-semibold text-brand-700" href={`mailto:${s.email}`}>{s.email}</a></li>}
              {s?.address && <li>Store: {s.address}{s.city ? `, ${s.city}` : ''}</li>}
            </ul>
          </Section>
          <Section title="Support hours">
            <p>We respond during store opening hours. Messages received after closing are answered the next morning.</p>
          </Section>
        </>
      ),
    },
    'delivery-info': {
      title: 'Delivery information',
      body: (
        <>
          <Section title="Where we deliver">
            <p>We deliver only to the pincodes listed below. Outside these areas you can still order for store pickup{s?.pickupEnabled ? '' : ' (when enabled)'}.</p>
            <div className="flex flex-wrap gap-1.5">
              {(s?.deliveryAreas || []).map((a) => (
                <span key={a.pincode} className="rounded-full bg-brand-50 px-3 py-1 text-sm font-medium text-brand-800">{a.pincode} · {a.area}</span>
              ))}
            </div>
          </Section>
          <Section title="Charges">
            <ul className="list-disc space-y-1 pl-5">
              <li>Delivery fee: {s ? formatPrice(s.deliveryFee) : '—'} per order.</li>
              <li>Free delivery on orders above {s ? formatPrice(s.freeDeliveryAbove) : '—'}.</li>
              <li>Minimum order value: {s ? formatPrice(s.minOrderAmount) : '—'}.</li>
            </ul>
          </Section>
          <Section title="Delivery slots">
            <p>Choose a slot at checkout. Slots close a little before they start so we can pack your order fresh.</p>
            <ul className="list-disc space-y-1 pl-5">{(s?.deliveryWindows || []).map((w) => <li key={w.id}>{w.label}</li>)}</ul>
          </Section>
          {s?.pickupEnabled && (
            <Section title="Store pickup">
              <p>{s.pickupInstructions}</p>
              {s.pickupAddress && <p className="font-medium">{s.pickupAddress}</p>}
            </Section>
          )}
        </>
      ),
    },
    'refund-policy': {
      title: 'Cancellation & refund policy',
      body: (
        <>
          <Section title="Cancelling an order">
            <p>You can cancel from “My orders” until the store starts packing it. After that, please call us at {phone}.</p>
          </Section>
          <Section title="Refunds for online payments">
            <p>
              If a prepaid order is cancelled, we start a refund to your original payment method. Your order page shows
              the refund status. We mark it “Refunded” only after the payment provider confirms it — usually 5–7 working days for cards and netbanking, sooner for UPI.
            </p>
          </Section>
          <Section title="Cash on delivery">
            <p>No payment is collected for cancelled cash-on-delivery orders, so no refund is needed.</p>
          </Section>
          <Section title="Damaged or wrong items">
            <p>Please check items at delivery and tell the delivery person or call us the same day so we can make it right.</p>
          </Section>
        </>
      ),
    },
    terms: {
      title: 'Terms & conditions',
      body: (
        <>
          <p className="text-sm text-ink-500">This is a template. Have it reviewed before going live.</p>
          <Section title="Orders">
            <p>Orders are subject to availability. If an item becomes unavailable, we will inform you and it will not be charged.</p>
          </Section>
          <Section title="Prices">
            <p>All prices are in Indian Rupees and include applicable taxes. The final payable amount is calculated by our system at checkout.</p>
          </Section>
          <Section title="Delivery">
            <p>Delivery slots are estimates. We deliver only to listed pincodes and may contact you if we are delayed.</p>
          </Section>
          <Section title="Accounts">
            <p>Keep your login details private. You are responsible for orders placed from your account.</p>
          </Section>
        </>
      ),
    },
    privacy: {
      title: 'Privacy policy',
      body: (
        <>
          <p className="text-sm text-ink-500">This is a template. Have it reviewed before going live.</p>
          <Section title="What we collect">
            <p>Your name, phone, email and delivery addresses, and your order history — only to process and deliver your orders.</p>
          </Section>
          <Section title="Payments">
            <p>Online payments are processed by Razorpay. We never see or store your card, UPI PIN or bank login details.</p>
          </Section>
          <Section title="WhatsApp">
            <p>We message you on WhatsApp only if you choose to contact us there, or if you have opted in to order updates.</p>
          </Section>
          <Section title="Your choices">
            <p>You can ask us to update or delete your account information by contacting {phone}.</p>
          </Section>
        </>
      ),
    },
  };
}

export default function ContentPage({ page }) {
  const settings = useSelector((s) => s.store.settings);
  const content = pages(settings)[page];
  useEffect(() => {
    document.title = `${content.title} — Manshu Kirana Store`;
  }, [content.title]);
  return (
    <div className="container-page py-6">
      <nav aria-label="Breadcrumb" className="text-xs text-ink-500">
        <Link to="/" className="hover:text-brand-700">Home</Link>
        <span className="mx-1.5">/</span>
        <span className="text-ink-700">{content.title}</span>
      </nav>
      <article className="mt-4 max-w-3xl rounded-3xl bg-white p-6 shadow-[var(--shadow-card)] sm:p-10">
        <h1 className="text-2xl font-extrabold sm:text-3xl">{content.title}</h1>
        <div className="mt-4">{content.body}</div>
      </article>
    </div>
  );
}
