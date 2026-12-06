import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { get } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';
import { formatPrice } from '../../utils/format.js';
import { LocationPicker } from '../../components/location/LocationPicker.jsx';

const emptyValues = {
  label: 'Home',
  name: '',
  phone: '',
  line1: '',
  line2: '',
  landmark: '',
  city: '',
  pincode: '',
  deliveryInstructions: '',
  coordinates: null,
  formattedAddress: '',
  isDefault: false,
};

export function AddressForm({ initial = null, defaultName = '', defaultPhone = '', submitting = false, error = null, onSubmit, onCancel }) {
  const { t } = useTranslation('account');
  const errorText = useErrorText();
  const savedLocation = useSelector((s) => s.store.location);
  const [form, setForm] = useState(() => ({
    ...emptyValues,
    name: defaultName || '',
    phone: defaultPhone || '',
    ...(!initial && savedLocation?.coordinates
      ? {
          coordinates: savedLocation.coordinates,
          formattedAddress: savedLocation.formattedAddress || '',
          line1: savedLocation.line1 || '',
          city: savedLocation.city || '',
          pincode: savedLocation.pincode || '',
        }
      : {}),
    ...(initial || {}),
  }));
  const [pinCheck, setPinCheck] = useState(null);
  const geofence = useSelector((s) => s.store.settings?.geofence) || null;

  // Map pin: always saved; reverse-geocoded details only fill fields the customer left empty
  const onLocation = (coords, details) => {
    setForm((f) => ({
      ...f,
      coordinates: coords,
      formattedAddress: details?.formattedAddress ?? f.formattedAddress,
      line1: f.line1 || details?.line1 || '',
      city: f.city || details?.city || '',
      pincode: f.pincode || details?.pincode || '',
    }));
  };

  useEffect(() => {
    setForm({
      ...emptyValues,
      name: defaultName || '',
      phone: defaultPhone || '',
      ...(initial || {}),
    });
  }, [initial, defaultName, defaultPhone]);

  useEffect(() => {
    const pin = form.pincode.trim();
    if (!/^\d{6}$/.test(pin)) {
      setPinCheck(null);
      return undefined;
    }
    let active = true;
    get('/delivery/check', { params: { pincode: pin } })
      .then((d) => {
        if (active) setPinCheck(d);
      })
      .catch(() => {
        if (active) setPinCheck(null);
      });
    return () => {
      active = false;
    };
  }, [form.pincode]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const handleSubmit = (e) => {
    e.preventDefault();
    onSubmit({
      label: form.label.trim() || 'Home',
      name: form.name.trim(),
      phone: form.phone.trim(),
      line1: form.line1.trim(),
      line2: form.line2.trim(),
      landmark: form.landmark.trim(),
      city: form.city.trim(),
      pincode: form.pincode.trim(),
      deliveryInstructions: form.deliveryInstructions.trim(),
      coordinates: form.coordinates || null,
      formattedAddress: (form.formattedAddress || '').trim().slice(0, 300),
      isDefault: Boolean(form.isDefault),
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && (
        <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm font-medium text-red-800">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <span>{errorText(error)}</span>
        </div>
      )}

      <fieldset className="space-y-2 rounded-2xl border border-ink-200 p-3.5">
        <legend className="px-1 text-sm font-semibold text-ink-800">{t('location:map.pinTitle')}</legend>
        <p className="text-sm text-ink-600">{t('location:map.pinIntro')}</p>
        <LocationPicker value={form.coordinates} onChange={onLocation} geofence={geofence} pinMode="center" />
        {form.coordinates && form.formattedAddress && <p className="text-xs text-ink-600">{form.formattedAddress}</p>}
        {!form.coordinates && geofence?.active && (
          <p className="text-sm font-medium text-saffron-900">{t('location:map.pinNeeded')}</p>
        )}
      </fieldset>

      <div className="flex flex-wrap gap-2" role="group" aria-label={t('addresses.labelHeading')}>
        {[
          { key: 'Home', text: t('addresses.labels.Home') },
          { key: 'Work', text: t('addresses.labels.Work') },
          { key: 'Other', text: t('addresses.labels.Other') },
        ].map((opt) => (
          <button
            key={opt.key}
            type="button"
            onClick={() => setForm((f) => ({ ...f, label: opt.key }))}
            aria-pressed={form.label === opt.key}
            className={`min-h-11 rounded-full border px-4 text-sm font-semibold transition ${
              form.label === opt.key
                ? 'border-brand-700 bg-brand-700 text-white'
                : 'border-ink-200 bg-white text-ink-800 hover:bg-ink-50'
            }`}
          >
            {opt.text}
          </button>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="addr-name" className="block text-sm font-semibold text-ink-800">
            {t('addresses.name')}
          </label>
          <input
            id="addr-name"
            type="text"
            required
            minLength={2}
            maxLength={60}
            value={form.name}
            onChange={set('name')}
            className="mt-1.5 h-12 w-full rounded-xl border border-ink-300 px-3.5 text-base text-ink-900 focus:border-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-100"
          />
        </div>
        <div>
          <label htmlFor="addr-phone" className="block text-sm font-semibold text-ink-800">
            {t('addresses.phone')}
          </label>
          <input
            id="addr-phone"
            type="tel"
            inputMode="numeric"
            pattern="[6-9][0-9]{9}"
            maxLength={10}
            required
            value={form.phone}
            onChange={set('phone')}
            className="mt-1.5 h-12 w-full rounded-xl border border-ink-300 px-3.5 text-base tabular text-ink-900 focus:border-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-100"
          />
        </div>
      </div>

      <div>
        <label htmlFor="addr-line1" className="block text-sm font-semibold text-ink-800">
          {t('addresses.line1')}
        </label>
        <input
          id="addr-line1"
          type="text"
          required
          minLength={3}
          maxLength={160}
          value={form.line1}
          onChange={set('line1')}
          className="mt-1.5 h-12 w-full rounded-xl border border-ink-300 px-3.5 text-base text-ink-900 focus:border-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-100"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="addr-line2" className="block text-sm font-semibold text-ink-800">
            {t('addresses.line2')}
          </label>
          <input
            id="addr-line2"
            type="text"
            maxLength={160}
            value={form.line2}
            onChange={set('line2')}
            className="mt-1.5 h-12 w-full rounded-xl border border-ink-300 px-3.5 text-base text-ink-900 focus:border-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-100"
          />
        </div>
        <div>
          <label htmlFor="addr-landmark" className="block text-sm font-semibold text-ink-800">
            {t('addresses.landmark')}
          </label>
          <input
            id="addr-landmark"
            type="text"
            maxLength={120}
            value={form.landmark}
            onChange={set('landmark')}
            className="mt-1.5 h-12 w-full rounded-xl border border-ink-300 px-3.5 text-base text-ink-900 focus:border-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-100"
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="addr-city" className="block text-sm font-semibold text-ink-800">
            {t('addresses.city')}
          </label>
          <input
            id="addr-city"
            type="text"
            required
            minLength={2}
            maxLength={60}
            value={form.city}
            onChange={set('city')}
            className="mt-1.5 h-12 w-full rounded-xl border border-ink-300 px-3.5 text-base text-ink-900 focus:border-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-100"
          />
        </div>
        <div>
          <label htmlFor="addr-pincode" className="block text-sm font-semibold text-ink-800">
            {t('addresses.pincode')}
          </label>
          <input
            id="addr-pincode"
            type="text"
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            value={form.pincode}
            onChange={set('pincode')}
            className="mt-1.5 h-12 w-full rounded-xl border border-ink-300 px-3.5 text-base tabular text-ink-900 focus:border-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-100"
          />
          {pinCheck && !geofence?.active && (
            <p className={`mt-1.5 flex items-center gap-1.5 text-sm font-medium ${pinCheck.deliverable ? 'text-brand-700' : 'text-saffron-900'}`}>
              {pinCheck.deliverable ? (
                <>
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{t('addresses.pinDeliverable', { area: pinCheck.area, fee: formatPrice(pinCheck.deliveryFee) })}</span>
                </>
              ) : (
                <>
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{t('addresses.pinPickupOnly', { pincode: pinCheck.pincode })}</span>
                </>
              )}
            </p>
          )}
        </div>
      </div>

      <div>
        <label htmlFor="addr-instructions" className="block text-sm font-semibold text-ink-800">
          {t('addresses.instructions')}
        </label>
        <input
          id="addr-instructions"
          type="text"
          maxLength={200}
          value={form.deliveryInstructions}
          onChange={set('deliveryInstructions')}
          placeholder={t('addresses.instructionsPlaceholder')}
          className="mt-1.5 h-12 w-full rounded-xl border border-ink-300 px-3.5 text-base text-ink-900 focus:border-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-100"
        />
      </div>

      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-semibold text-ink-800">
        <input
          type="checkbox"
          checked={Boolean(form.isDefault)}
          onChange={(e) => setForm((f) => ({ ...f, isDefault: e.target.checked }))}
          className="h-5 w-5 rounded border-ink-300 text-brand-700 focus:ring-brand-600"
        />
        <span>{t('addresses.makeDefault')}</span>
      </label>

      <div className="flex flex-wrap gap-3 pt-1">
        <Button type="submit" size="lg" disabled={submitting}>
          {t('addresses.save')}
        </Button>
        {onCancel && (
          <Button type="button" variant="secondary" size="lg" onClick={onCancel} disabled={submitting}>
            {t('common:cancel')}
          </Button>
        )}
      </div>
    </form>
  );
}
