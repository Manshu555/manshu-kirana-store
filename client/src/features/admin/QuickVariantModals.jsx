import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle } from 'lucide-react';
import { patch } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { Modal } from '../../components/ui/Modal.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';
import { useAdminToast } from './AdminToast.jsx';
import { formatAdminStock, paiseToRupeeStr, parseAdminQty, parseRupees } from './rupees.js';

export function QuickPriceModal({ product, onClose, onSaved }) {
  const { t } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();
  const variants = product?.variants || [];
  const [variantId, setVariantId] = useState(variants[0]?.id || '');
  const selected = variants.find((v) => v.id === variantId) || variants[0];

  const [priceStr, setPriceStr] = useState('');
  const [mrpStr, setMrpStr] = useState('');
  const [perQtyStr, setPerQtyStr] = useState('1 kg');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!selected) return;
    setErr('');
    if (selected.kind === 'loose' && selected.loose) {
      setPriceStr(paiseToRupeeStr(selected.loose.rate.pricePaise));
      setMrpStr(selected.loose.mrpRate ? paiseToRupeeStr(selected.loose.mrpRate.pricePaise) : '');
      setPerQtyStr(formatAdminStock(selected.loose.rate.perQty, selected.loose.baseUnit));
    } else {
      setPriceStr(paiseToRupeeStr(selected.price));
      setMrpStr(paiseToRupeeStr(selected.mrp));
    }
  }, [selected?.id, product?.id]);

  if (!product || !selected) return null;

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    const pricePaise = parseRupees(priceStr);
    if (pricePaise === null) {
      setErr(t('products.form.validation.invalidPrice'));
      return;
    }

    let payload;
    if (selected.kind === 'loose' && selected.loose) {
      const perQty = parseAdminQty(perQtyStr, selected.loose.baseUnit);
      if (!perQty || pricePaise < 1) {
        setErr(t('products.form.validation.invalidLoose'));
        return;
      }
      const mrpPaise = mrpStr.trim() ? parseRupees(mrpStr) : null;
      if (mrpStr.trim() && (mrpPaise === null || mrpPaise < 1)) {
        setErr(t('products.form.validation.invalidPrice'));
        return;
      }
      payload = {
        rate: { pricePaise, perQty },
        mrpRate: mrpPaise ? { pricePaise: mrpPaise, perQty } : null,
      };
    } else {
      const mrpPaise = parseRupees(mrpStr);
      if (mrpPaise === null) {
        setErr(t('products.form.validation.invalidPrice'));
        return;
      }
      payload = { price: pricePaise, mrp: mrpPaise };
    }

    setSaving(true);
    try {
      const res = await patch(`/admin/products/${product.id}/variants/${selected.id}/price`, payload);
      toast(t('products.toast.priceSaved'));
      onSaved(res.product);
      onClose();
    } catch (error) {
      setErr(errorText(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={Boolean(product)} onClose={onClose} title={t('products.quickPrice.title')}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm font-semibold text-ink-700">{product.name}</p>
        {variants.length > 1 && (
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-700">{t('products.quickPrice.chooseOption')}</span>
            <select
              value={selected.id}
              onChange={(e) => setVariantId(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-[15px]"
            >
              {variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label} ({v.sku})
                </option>
              ))}
            </select>
          </label>
        )}
        {selected.kind === 'loose' && selected.loose ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-sm font-semibold text-ink-700">{t('products.form.ratePrice')}</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={priceStr}
                  onChange={(e) => setPriceStr(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-[15px]"
                  required
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-semibold text-ink-700">{t('products.form.ratePer')}</span>
                <input
                  type="text"
                  value={perQtyStr}
                  onChange={(e) => setPerQtyStr(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-[15px]"
                  required
                />
              </label>
            </div>
            <label className="block">
              <span className="mb-1 block text-sm font-semibold text-ink-700">{t('products.form.mrpRatePrice')}</span>
              <input
                type="text"
                inputMode="decimal"
                value={mrpStr}
                onChange={(e) => setMrpStr(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-[15px]"
              />
            </label>
          </>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-sm font-semibold text-ink-700">{t('products.form.priceRupees')}</span>
              <input
                type="text"
                inputMode="decimal"
                value={priceStr}
                onChange={(e) => setPriceStr(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-[15px]"
                required
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-semibold text-ink-700">{t('products.form.mrpRupees')}</span>
              <input
                type="text"
                inputMode="decimal"
                value={mrpStr}
                onChange={(e) => setMrpStr(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-[15px]"
                required
              />
            </label>
          </div>
        )}
        {err && (
          <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{err}</span>
          </p>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('products.form.cancel')}
          </Button>
          <Button type="submit" loading={saving}>
            {t('products.quickPrice.save')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function QuickStockModal({ product, onClose, onSaved }) {
  const { t } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();
  const variants = product?.variants || [];
  const [variantId, setVariantId] = useState(variants[0]?.id || '');
  const selected = variants.find((v) => v.id === variantId) || variants[0];

  const [mode, setMode] = useState('delta');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('restock');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    setErr('');
    setAmount('');
    setMode('delta');
    setReason('restock');
    setNote('');
  }, [selected?.id, product?.id]);

  if (!product || !selected) return null;

  const isLoose = selected.kind === 'loose';
  const availableReasons = isLoose
    ? ['restock', 'admin_adjustment', 'damage_or_expiry', 'correction', 'weighing_variance']
    : ['restock', 'admin_adjustment', 'damage_or_expiry', 'correction'];

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    const body = { note: note.trim() };

    if (mode === 'out') {
      body.reason = 'mark_out_of_stock';
    } else {
      body.reason = reason;
      const raw = amount.trim();
      const val = isLoose ? raw : Number(raw);
      if (!raw || (!isLoose && (!Number.isSafeInteger(val) || (mode === 'delta' && val === 0)))) {
        setErr(t('errors:QTY_NOT_INTEGER'));
        return;
      }
      if (mode === 'delta') body.delta = val;
      else body.setTo = val;
    }

    setSaving(true);
    try {
      await patch(`/admin/products/${product.id}/variants/${selected.id}/stock`, body);
      toast(t('products.toast.stockSaved'));
      onSaved();
      onClose();
    } catch (error) {
      setErr(errorText(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={Boolean(product)} onClose={onClose} title={t('products.quickStock.title')}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm font-semibold text-ink-700">{product.name}</p>
        {variants.length > 1 && (
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-700">{t('products.quickStock.chooseOption')}</span>
            <select
              value={selected.id}
              onChange={(e) => setVariantId(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-[15px]"
            >
              {variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label} ({v.sku})
                </option>
              ))}
            </select>
          </label>
        )}
        <p className="rounded-xl bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-800">
          {t('products.quickStock.current', { stock: formatAdminStock(selected.stock, selected.stockUnit) })}
        </p>

        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-ink-700">{t('products.quickStock.modeLabel')}</span>
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value)}
            className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-[15px]"
          >
            <option value="delta">{t('products.quickStock.modeDelta')}</option>
            <option value="set">{t('products.quickStock.modeSet')}</option>
            <option value="out">{t('products.quickStock.modeOut')}</option>
          </select>
        </label>

        {mode !== 'out' && (
          <>
            <label className="block">
              <span className="mb-1 block text-sm font-semibold text-ink-700">
                {isLoose ? t('products.quickStock.amount') : t('products.quickStock.amountPacks')}
              </span>
              <input
                type="text"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder={isLoose ? '2.5 kg' : '10'}
                className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-[15px]"
                required
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-semibold text-ink-700">{t('products.quickStock.reason')}</span>
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-[15px]"
              >
                {availableReasons.map((r) => (
                  <option key={r} value={r}>
                    {t(`products.quickStock.reasons.${r}`)}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}

        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-ink-700">{t('products.quickStock.note')}</span>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-[15px]"
          />
        </label>

        {err && (
          <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{err}</span>
          </p>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('products.form.cancel')}
          </Button>
          <Button type="submit" loading={saving}>
            {t('products.quickStock.save')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
