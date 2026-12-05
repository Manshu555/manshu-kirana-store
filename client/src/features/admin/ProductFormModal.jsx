import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Plus, Trash2, Upload } from 'lucide-react';
import { linePrice, pricePerDisplayUnit } from '@mks/shared/pricing';
import { validateLooseConfig } from '@mks/shared/looseRules';
import { api, post, put } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { Modal } from '../../components/ui/Modal.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';
import { formatPrice } from '../../utils/format.js';
import { useAdminToast } from './AdminToast.jsx';
import { formatAdminStock, paiseToRupeeStr, parseAdminQty, parseRupees } from './rupees.js';

const PACKAGED_UNITS = ['kg', 'g', 'l', 'ml', 'packet', 'piece', 'dozen', 'pack', 'bottle', 'pouch', 'bag', 'bori', 'bundle', 'crate', 'carton', 'case', 'sack'];
const PACKAGING_TYPES = ['unit', 'bottle', 'pouch', 'packet', 'bundle', 'crate', 'carton', 'case', 'bag', 'sack'];

const MEASURE_DEFAULTS = {
  weight: {
    baseUnit: 'g',
    displayUnit: 'kg',
    displayOptions: ['kg', 'g'],
    ratePerStr: '1 kg',
    minQtyStr: '250 g',
    stepQtyStr: '50 g',
    maxQtyStr: '10 kg',
    presetsStr: '250 g, 500 g, 1 kg, 2 kg',
    lowStockStr: '2 kg',
  },
  volume: {
    baseUnit: 'ml',
    displayUnit: 'l',
    displayOptions: ['l', 'ml'],
    ratePerStr: '1 l',
    minQtyStr: '250 ml',
    stepQtyStr: '50 ml',
    maxQtyStr: '10 l',
    presetsStr: '250 ml, 500 ml, 1 l, 2 l',
    lowStockStr: '2 l',
  },
  count: {
    baseUnit: 'piece',
    displayUnit: 'piece',
    displayOptions: ['piece', 'packet'],
    ratePerStr: '1 piece',
    minQtyStr: '1 piece',
    stepQtyStr: '1 piece',
    maxQtyStr: '50 piece',
    presetsStr: '1 piece, 6 piece, 12 piece',
    lowStockStr: '20 piece',
  },
};

const measureForBase = (b) => (b === 'ml' ? 'volume' : b === 'piece' ? 'count' : 'weight');

function emptyPackaged() {
  return {
    key: Math.random().toString(36).slice(2),
    kind: 'packaged',
    sku: '',
    label: '',
    unitValue: '1',
    unit: 'kg',
    mrpStr: '',
    priceStr: '',
    stockStr: '0',
    lowStockStr: '',
    isActive: true,
    wholesaleEnabled: false,
    sellingUnit: '',
    packagingType: 'unit',
    unitsPerPack: '1',
    minimumOrderQuantity: '1',
    quantityIncrement: '1',
    wholesalePriceStr: '',
    bulkPricingTiers: [],
    stockSourceSku: '',
    returnablePackagingEnabled: false,
    crateDepositStr: '0',
  };
}

function emptyLoose(measure = 'weight') {
  const d = MEASURE_DEFAULTS[measure];
  return {
    key: Math.random().toString(36).slice(2),
    kind: 'loose',
    sku: '',
    measure,
    baseUnit: d.baseUnit,
    displayUnit: d.displayUnit,
    ratePriceStr: '',
    ratePerStr: d.ratePerStr,
    mrpRatePriceStr: '',
    minQtyStr: d.minQtyStr,
    stepQtyStr: d.stepQtyStr,
    maxQtyStr: d.maxQtyStr,
    presetsStr: d.presetsStr,
    allowCustomQty: true,
    stockStr: '0',
    lowStockStr: '',
    isActive: true,
    wholesaleEnabled: false,
    sellingUnit: '',
    packagingType: 'unit',
    unitsPerPack: '1',
    minimumOrderQuantity: '1',
    quantityIncrement: '1',
    wholesalePriceStr: '',
    bulkPricingTiers: [],
    stockSourceSku: '',
    returnablePackagingEnabled: false,
    crateDepositStr: '0',
  };
}

function variantToDraft(v) {
  if (v.kind === 'loose' && v.loose) {
    const l = v.loose;
    const measure = measureForBase(l.baseUnit);
    return {
      key: v.id,
      id: v.id,
      kind: 'loose',
      sku: v.sku,
      measure,
      baseUnit: l.baseUnit,
      displayUnit: l.displayUnit,
      ratePriceStr: paiseToRupeeStr(l.rate.pricePaise),
      ratePerStr: formatAdminStock(l.rate.perQty, l.baseUnit),
      mrpRatePriceStr: l.mrpRate ? paiseToRupeeStr(l.mrpRate.pricePaise) : '',
      minQtyStr: formatAdminStock(l.minQty, l.baseUnit),
      stepQtyStr: formatAdminStock(l.stepQty, l.baseUnit),
      maxQtyStr: formatAdminStock(l.maxQty, l.baseUnit),
      presetsStr: (l.presetQtys || []).map((q) => formatAdminStock(q, l.baseUnit)).join(', '),
      allowCustomQty: l.allowCustomQty !== false,
      stockStr: formatAdminStock(v.stock, l.baseUnit),
      currentStock: v.stock,
      stockUnit: l.baseUnit,
      lowStockStr: v.lowStockThreshold != null ? formatAdminStock(v.lowStockThreshold, l.baseUnit) : '',
      isActive: v.isActive !== false,
    };
  }
  return {
    key: v.id,
    id: v.id,
    kind: 'packaged',
    sku: v.sku,
    label: v.label,
    unitValue: String(v.unitValue ?? 1),
    unit: v.unit || 'pack',
    mrpStr: paiseToRupeeStr(v.mrp),
    priceStr: paiseToRupeeStr(v.price),
    stockStr: String(v.stock ?? 0),
    currentStock: v.stock,
    stockUnit: 'pack',
    lowStockStr: v.lowStockThreshold != null ? String(v.lowStockThreshold) : '',
    isActive: v.isActive !== false,
    wholesaleEnabled: Boolean(v.wholesaleEnabled),
    sellingUnit: v.sellingUnit || '',
    packagingType: v.packagingType || 'unit',
    unitsPerPack: String(v.unitsPerPack ?? 1),
    minimumOrderQuantity: String(v.minimumOrderQuantity ?? 1),
    quantityIncrement: String(v.quantityIncrement ?? 1),
    wholesalePriceStr: v.wholesalePrice != null ? paiseToRupeeStr(v.wholesalePrice) : '',
    bulkPricingTiers: (v.bulkPricingTiers || []).map((tier) => ({
      minQty: String(tier.minQty),
      priceStr: paiseToRupeeStr(tier.pricePaise),
    })),
    stockSourceSku: v.stockSourceVariantId ? '' : '',
    stockSourceVariantId: v.stockSourceVariantId || null,
    returnablePackagingEnabled: Boolean(v.returnablePackagingEnabled),
    crateDepositStr: v.returnablePackagingEnabled && v.crateDeposit ? paiseToRupeeStr(v.crateDeposit) : '0',
  };
}

function buildLooseFromDraft(v) {
  const baseUnit = v.baseUnit;
  const pricePaise = parseRupees(v.ratePriceStr);
  const perQty = parseAdminQty(v.ratePerStr, baseUnit);
  const mrpPaise = v.mrpRatePriceStr.trim() ? parseRupees(v.mrpRatePriceStr) : null;
  const minQty = parseAdminQty(v.minQtyStr, baseUnit);
  const stepQty = parseAdminQty(v.stepQtyStr, baseUnit);
  const maxQty = parseAdminQty(v.maxQtyStr, baseUnit);
  const presetQtys = v.presetsStr
    .split(',')
    .map((s) => parseAdminQty(s, baseUnit))
    .filter((n) => Number.isSafeInteger(n) && n > 0)
    .filter((n, i, arr) => arr.indexOf(n) === i)
    .sort((a, b) => a - b);

  if (!pricePaise || !perQty || !minQty || !stepQty || !maxQty || presetQtys.length === 0) return null;
  if (v.mrpRatePriceStr.trim() && !mrpPaise) return null;

  const loose = {
    baseUnit,
    displayUnit: v.displayUnit,
    rate: { pricePaise, perQty },
    ...(mrpPaise ? { mrpRate: { pricePaise: mrpPaise, perQty } } : {}),
    minQty,
    stepQty,
    maxQty,
    presetQtys,
    allowCustomQty: Boolean(v.allowCustomQty),
  };
  return validateLooseConfig(loose).length === 0 ? loose : null;
}

function LoosePreviewBox({ draft }) {
  const { t } = useTranslation('admin');
  const [serverPreview, setServerPreview] = useState(null);
  const loose = useMemo(() => buildLooseFromDraft(draft), [draft]);

  useEffect(() => {
    if (!loose) {
      setServerPreview(null);
      return undefined;
    }
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const res = await post('/admin/products/preview-price', { loose });
        if (active) setServerPreview(res);
      } catch {
        if (active) setServerPreview(null);
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [loose]);

  const localPreview = useMemo(() => {
    if (!loose) return null;
    try {
      return {
        displayUnit: loose.displayUnit,
        pricePerDisplayUnit: pricePerDisplayUnit(loose, 'rate'),
        samples: loose.presetQtys.map((qty) => ({
          qty,
          label: formatAdminStock(qty, loose.baseUnit),
          lineTotal: linePrice({ kind: 'loose', loose }, qty),
        })),
      };
    } catch {
      return null;
    }
  }, [loose]);

  const data = serverPreview || localPreview;
  return (
    <div className="rounded-xl border border-brand-200 bg-brand-50/70 p-3">
      <p className="text-xs font-bold uppercase tracking-wide text-brand-800">{t('products.form.previewTitle')}</p>
      {data ? (
        <div className="mt-1.5 space-y-1.5">
          <p className="text-base font-extrabold text-ink-900 tabular">
            {t('products.form.previewRate', { price: formatPrice(data.pricePerDisplayUnit), unit: data.displayUnit })}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {data.samples.map((s) => (
              <span key={s.qty} className="rounded-lg border border-brand-200 bg-white px-2.5 py-1 text-xs font-semibold text-ink-800 tabular">
                {s.label} · {formatPrice(s.lineTotal)}
              </span>
            ))}
          </div>
        </div>
      ) : (
        <p className="mt-1 text-sm text-ink-600">{t('products.form.previewEmpty')}</p>
      )}
    </div>
  );
}

export function ProductFormModal({ open, product, categories, onClose, onSaved }) {
  const { t } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();
  const fileRef = useRef(null);
  const isEdit = Boolean(product?.id);

  const [name, setName] = useState('');
  const [nameHi, setNameHi] = useState('');
  const [brand, setBrand] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [description, setDescription] = useState('');
  const [descriptionHi, setDescriptionHi] = useState('');
  const [keywordsHiStr, setKeywordsHiStr] = useState('');
  const [images, setImages] = useState([]);
  const [variants, setVariants] = useState([emptyPackaged()]);
  const [isActive, setIsActive] = useState(true);
  const [isFeatured, setIsFeatured] = useState(false);
  const [isBestSeller, setIsBestSeller] = useState(false);
  const [isDailyEssential, setIsDailyEssential] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const lockedIds = new Set(product?.lockedVariantIds || []);

  useEffect(() => {
    if (!open) return;
    setErr('');
    if (product) {
      setName(product.name || '');
      setNameHi(product.nameHi || '');
      setBrand(product.brand || '');
      setCategoryId(product.category?.id || categories[0]?.id || '');
      setDescription(product.description || '');
      setDescriptionHi(product.descriptionHi || '');
      setKeywordsHiStr((product.searchKeywordsHi || []).join(', '));
      setImages((product.images || []).map((im) => ({ ...im })));
      setVariants((product.variants || []).length ? product.variants.map(variantToDraft) : [emptyPackaged()]);
      setIsActive(product.isActive !== false);
      setIsFeatured(Boolean(product.isFeatured));
      setIsBestSeller(Boolean(product.isBestSeller));
      setIsDailyEssential(Boolean(product.isDailyEssential));
    } else {
      setName('');
      setNameHi('');
      setBrand('');
      setCategoryId(categories[0]?.id || '');
      setDescription('');
      setDescriptionHi('');
      setKeywordsHiStr('');
      setImages([]);
      setVariants([emptyPackaged()]);
      setIsActive(true);
      setIsFeatured(false);
      setIsBestSeller(false);
      setIsDailyEssential(false);
    }
  }, [open, product?.id, categories]);

  const updateVariant = (key, patchObj) =>
    setVariants((prev) => prev.map((v) => (v.key === key ? { ...v, ...patchObj } : v)));

  const switchVariantKind = (v, nextKind) => {
    if (v.id && lockedIds.has(v.id)) return;
    setVariants((prev) =>
      prev.map((item) => {
        if (item.key !== v.key) return item;
        const fresh = nextKind === 'loose' ? emptyLoose() : emptyPackaged();
        return { ...fresh, key: item.key, id: item.id, sku: item.sku, isActive: item.isActive };
      }),
    );
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    setErr('');
    try {
      const form = new FormData();
      form.append('image', file);
      const res = await api.post('/admin/uploads/image', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const uploaded = res.data.data;
      setImages((prev) => [...prev, { url: uploaded.url, publicId: uploaded.publicId || '', altEn: name.trim(), altHi: nameHi.trim() }]);
      toast(t('products.toast.uploaded'));
    } catch (error) {
      setErr(errorText(error));
    } finally {
      setUploading(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    if (name.trim().length < 2) return setErr(t('products.form.validation.nameRequired'));
    if (!categoryId) return setErr(t('products.form.validation.categoryRequired'));

    const builtVariants = [];
    for (const v of variants) {
      if (!v.sku.trim()) return setErr(t('products.form.validation.skuRequired'));
      if (v.kind === 'loose') {
        const loose = buildLooseFromDraft(v);
        if (!loose) return setErr(t('products.form.validation.invalidLoose'));
        const stockParsed = v.id ? 0 : parseAdminQty(v.stockStr || '0', loose.baseUnit) ?? (v.stockStr.trim() === '0' ? 0 : null);
        if (stockParsed === null) return setErr(t('products.form.validation.invalidLoose'));
        const lowParsed = v.lowStockStr.trim() ? parseAdminQty(v.lowStockStr, loose.baseUnit) : null;
        if (v.lowStockStr.trim() && lowParsed === null) return setErr(t('products.form.validation.invalidLoose'));
        builtVariants.push({
          ...(v.id ? { id: v.id } : {}),
          kind: 'loose',
          sku: v.sku.trim().toUpperCase(),
          stock: stockParsed,
          lowStockThreshold: lowParsed,
          isActive: v.isActive,
          loose,
        });
      } else {
        const price = parseRupees(v.priceStr);
        const mrp = parseRupees(v.mrpStr);
        if (price === null || mrp === null) return setErr(t('products.form.validation.invalidPrice'));
        const unitValue = Number(v.unitValue);
        const stock = v.id ? 0 : Number(v.stockStr || 0);
        const low = v.lowStockStr.trim() ? Number(v.lowStockStr) : null;
        if (!Number.isFinite(unitValue) || unitValue <= 0 || !Number.isSafeInteger(stock) || stock < 0) {
          return setErr(t('errors:VALIDATION_FAILED'));
        }
        const unitsPerPack = Math.max(1, Number(v.unitsPerPack) || 1);
        const minimumOrderQuantity = Math.max(1, Number(v.minimumOrderQuantity) || 1);
        const quantityIncrement = Math.max(1, Number(v.quantityIncrement) || 1);
        const wholesalePrice = v.wholesalePriceStr?.trim() ? parseRupees(v.wholesalePriceStr) : null;
        if (v.wholesalePriceStr?.trim() && wholesalePrice === null) {
          return setErr(t('products.form.validation.invalidPrice'));
        }
        const bulkPricingTiers = [];
        for (const tier of v.bulkPricingTiers || []) {
          const minQ = Number(tier.minQty);
          const pPaise = parseRupees(tier.priceStr);
          if (!Number.isSafeInteger(minQ) || minQ < 1 || pPaise === null) {
            return setErr(t('products.form.validation.invalidPrice'));
          }
          bulkPricingTiers.push({ minQty: minQ, pricePaise: pPaise });
        }
        const returnable = Boolean(v.returnablePackagingEnabled);
        const crateDeposit = returnable && v.crateDepositStr?.trim() ? parseRupees(v.crateDepositStr) ?? 0 : 0;

        builtVariants.push({
          ...(v.id ? { id: v.id } : {}),
          kind: 'packaged',
          label: v.label.trim(),
          unitValue,
          unit: v.unit,
          sku: v.sku.trim().toUpperCase(),
          mrp,
          price,
          stock,
          lowStockThreshold: low,
          isActive: v.isActive,
          wholesaleEnabled: Boolean(v.wholesaleEnabled),
          sellingUnit: (v.sellingUnit || '').trim(),
          packagingType: v.packagingType || 'unit',
          unitsPerPack,
          minimumOrderQuantity,
          quantityIncrement,
          wholesalePrice,
          bulkPricingTiers,
          ...(v.stockSourceSku?.trim() ? { stockSourceSku: v.stockSourceSku.trim().toUpperCase() } : {}),
          ...(v.stockSourceVariantId && !v.stockSourceSku?.trim() ? { stockSourceVariantId: v.stockSourceVariantId } : {}),
          returnablePackagingEnabled: returnable,
          crateDeposit,
        });
      }
    }

    const cleanImages = images
      .filter((im) => im.url?.trim())
      .map((im) => ({
        url: im.url.trim(),
        publicId: im.publicId || '',
        altEn: im.altEn?.trim() || '',
        altHi: im.altHi?.trim() || '',
      }));

    const payload = {
      name: name.trim(),
      nameHi: nameHi.trim(),
      brand: brand.trim(),
      category: categoryId,
      description: description.trim(),
      descriptionHi: descriptionHi.trim(),
      searchKeywordsHi: keywordsHiStr
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      images: cleanImages,
      variants: builtVariants,
      isActive,
      isFeatured,
      isBestSeller,
      isDailyEssential,
    };

    setSaving(true);
    try {
      const res = isEdit ? await put(`/admin/products/${product.id}`, payload) : await post('/admin/products', payload);
      toast(t(isEdit ? 'products.toast.updated' : 'products.toast.created'));
      onSaved(res.product);
      onClose();
    } catch (error) {
      setErr(errorText(error));
    } finally {
      setSaving(false);
    }
  };

  const hasLoose = variants.some((v) => v.kind === 'loose');

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? t('products.form.editTitle') : t('products.form.createTitle')}
      className="sm:max-w-3xl"
    >
      <form onSubmit={submit} className="max-h-[78vh] space-y-6 overflow-y-auto pr-1">
        {/* Basic details */}
        <section className="space-y-3">
          <h3 className="text-base font-bold text-ink-900">{t('products.form.basicSection')}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-sm font-semibold text-ink-700">{t('products.form.nameEn')} *</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-[15px]"
              />
            </label>
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label htmlFor="prod-name-hi" className="text-sm font-semibold text-ink-700">
                  {t('products.form.nameHi')}
                </label>
                <button
                  type="button"
                  onClick={() => setNameHi(name)}
                  className="text-xs font-semibold text-brand-700 hover:underline"
                >
                  {t('products.form.copyEnglish')}
                </button>
              </div>
              <input
                id="prod-name-hi"
                type="text"
                value={nameHi}
                onChange={(e) => setNameHi(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-[15px]"
              />
            </div>
            <label className="block">
              <span className="mb-1 block text-sm font-semibold text-ink-700">{t('products.form.category')} *</span>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                required
                className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-[15px]"
              >
                <option value="">{t('products.form.selectCategory')}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.nameHi ? `(${c.nameHi})` : ''}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-semibold text-ink-700">{t('products.form.brand')}</span>
              <input
                type="text"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-[15px]"
              />
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-sm font-semibold text-ink-700">{t('products.form.descriptionEn')}</span>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-xl border border-ink-200 p-3 text-[15px]"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-semibold text-ink-700">{t('products.form.descriptionHi')}</span>
              <textarea
                rows={2}
                value={descriptionHi}
                onChange={(e) => setDescriptionHi(e.target.value)}
                className="w-full rounded-xl border border-ink-200 p-3 text-[15px]"
              />
            </label>
          </div>
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-700">{t('products.form.keywordsHi')}</span>
            <input
              type="text"
              value={keywordsHiStr}
              onChange={(e) => setKeywordsHiStr(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-[15px]"
            />
          </label>
          <div className="flex flex-wrap gap-4 pt-1">
            {[
              ['isActive', isActive, setIsActive],
              ['isFeatured', isFeatured, setIsFeatured],
              ['isBestSeller', isBestSeller, setIsBestSeller],
              ['isDailyEssential', isDailyEssential, setIsDailyEssential],
            ].map(([k, val, setter]) => (
              <label key={k} className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold text-ink-800">
                <input type="checkbox" checked={val} onChange={(e) => setter(e.target.checked)} className="h-5 w-5 accent-brand-700" />
                {t(`products.form.${k}`)}
              </label>
            ))}
          </div>
        </section>

        {/* Images */}
        <section className="space-y-3 border-t border-ink-100 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-bold text-ink-900">{t('products.form.imagesSection')}</h3>
            <div className="flex flex-wrap gap-2">
              <input ref={fileRef} type="file" accept="image/*" onChange={handleFileUpload} className="sr-only" />
              <Button type="button" variant="secondary" size="sm" loading={uploading} onClick={() => fileRef.current?.click()}>
                <Upload className="h-4 w-4" aria-hidden="true" />
                {uploading ? t('products.form.uploading') : t('products.form.uploadPhoto')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setImages((prev) => [...prev, { url: '', publicId: '', altEn: '', altHi: '' }])}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                {t('products.form.addImageUrl')}
              </Button>
            </div>
          </div>
          {images.map((im, idx) => (
            <div key={idx} className="grid gap-2 rounded-xl border border-ink-200 p-3 sm:grid-cols-[1fr_1fr_auto]">
              <input
                type="url"
                placeholder={t('products.form.imageUrl')}
                value={im.url}
                onChange={(e) => setImages((prev) => prev.map((x, i) => (i === idx ? { ...x, url: e.target.value } : x)))}
                className="min-h-11 rounded-xl border border-ink-200 px-3 text-sm sm:col-span-2"
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                {t('products.form.removeImage')}
              </Button>
              <input
                type="text"
                placeholder={t('products.form.imageAltEn')}
                value={im.altEn || ''}
                onChange={(e) => setImages((prev) => prev.map((x, i) => (i === idx ? { ...x, altEn: e.target.value } : x)))}
                className="min-h-11 rounded-xl border border-ink-200 px-3 text-sm"
              />
              <input
                type="text"
                placeholder={t('products.form.imageAltHi')}
                value={im.altHi || ''}
                onChange={(e) => setImages((prev) => prev.map((x, i) => (i === idx ? { ...x, altHi: e.target.value } : x)))}
                className="min-h-11 rounded-xl border border-ink-200 px-3 text-sm"
              />
            </div>
          ))}
        </section>

        {/* Variants */}
        <section className="space-y-3 border-t border-ink-100 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-bold text-ink-900">{t('products.form.optionsSection')}</h3>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={() => setVariants((p) => [...p, emptyPackaged()])}>
                {t('products.form.addPackaged')}
              </Button>
              {!hasLoose && (
                <Button type="button" variant="secondary" size="sm" onClick={() => setVariants((p) => [...p, emptyLoose()])}>
                  {t('products.form.addLoose')}
                </Button>
              )}
            </div>
          </div>

          {variants.map((v, idx) => {
            const isLocked = Boolean(v.id && lockedIds.has(v.id));
            return (
              <div key={v.key} className="space-y-3 rounded-2xl border border-ink-200 bg-surface p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-extrabold text-ink-900">{t('products.form.optionTitle', { n: idx + 1 })}</span>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label={t('products.form.kindLabel')}
                      value={v.kind}
                      disabled={isLocked}
                      onChange={(e) => switchVariantKind(v, e.target.value)}
                      className="min-h-11 rounded-xl border border-ink-200 bg-white px-3 text-sm font-semibold disabled:opacity-60"
                    >
                      <option value="packaged">{t('products.typePackaged')}</option>
                      {(!hasLoose || v.kind === 'loose') && <option value="loose">{t('products.typeLoose')}</option>}
                    </select>
                    {variants.length > 1 && !isLocked && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setVariants((prev) => prev.filter((x) => x.key !== v.key))}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                        {t('products.form.removeOption')}
                      </Button>
                    )}
                  </div>
                </div>
                {isLocked && <p className="text-xs text-ink-600">{t('products.form.kindLocked')}</p>}

                {v.kind === 'packaged' ? (
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className="block">
                      <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.sku')} *</span>
                      <input
                        type="text"
                        value={v.sku}
                        onChange={(e) => updateVariant(v.key, { sku: e.target.value.toUpperCase() })}
                        required
                        className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.packLabel')} *</span>
                      <input
                        type="text"
                        value={v.label}
                        onChange={(e) => updateVariant(v.key, { label: e.target.value })}
                        required
                        className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
                      />
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block">
                        <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.unitValue')}</span>
                        <input
                          type="number"
                          step="any"
                          min="0.01"
                          value={v.unitValue}
                          onChange={(e) => updateVariant(v.key, { unitValue: e.target.value })}
                          className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-2 text-sm"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.unit')}</span>
                        <select
                          value={v.unit}
                          onChange={(e) => updateVariant(v.key, { unit: e.target.value })}
                          className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-2 text-sm"
                        >
                          {PACKAGED_UNITS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <label className="block">
                      <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.mrpRupees')} *</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={v.mrpStr}
                        onChange={(e) => updateVariant(v.key, { mrpStr: e.target.value })}
                        required
                        className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.priceRupees')} *</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={v.priceStr}
                        onChange={(e) => updateVariant(v.key, { priceStr: e.target.value })}
                        required
                        className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.lowStock')}</span>
                      <input
                        type="number"
                        min="0"
                        value={v.lowStockStr}
                        onChange={(e) => updateVariant(v.key, { lowStockStr: e.target.value })}
                        className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
                      />
                    </label>
                    {!v.id ? (
                      <label className="block">
                        <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.initialStock')}</span>
                        <input
                          type="number"
                          min="0"
                          value={v.stockStr}
                          onChange={(e) => updateVariant(v.key, { stockStr: e.target.value })}
                          className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
                        />
                      </label>
                    ) : (
                      <p className="self-end text-xs font-semibold text-ink-700 sm:col-span-2">
                        {t('products.form.currentStock', { stock: formatAdminStock(v.currentStock, 'pack') })}
                      </p>
                    )}
                    <label className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-ink-800">
                      <input
                        type="checkbox"
                        checked={v.isActive}
                        onChange={(e) => updateVariant(v.key, { isActive: e.target.checked })}
                        className="h-5 w-5 accent-brand-700"
                      />
                      {t('products.form.optionActive')}
                    </label>

                    {/* Wholesale, Bulk Packaging & Optional Crate Deposit Settings */}
                    <div className="sm:col-span-3 space-y-3 rounded-xl border border-brand-200/80 bg-white p-3.5">
                      <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-sm font-bold text-brand-900">
                        <input
                          type="checkbox"
                          checked={Boolean(v.wholesaleEnabled)}
                          onChange={(e) => updateVariant(v.key, { wholesaleEnabled: e.target.checked })}
                          className="h-4 w-4 accent-brand-700"
                        />
                        {t('products.form.wholesaleEnabled')}
                      </label>

                      {v.wholesaleEnabled && (
                        <div className="grid gap-3 pt-1 sm:grid-cols-3">
                          <label className="block">
                            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.sellingUnit')}</span>
                            <input
                              type="text"
                              value={v.sellingUnit || ''}
                              onChange={(e) => updateVariant(v.key, { sellingUnit: e.target.value })}
                              placeholder="Crate / Carton / 25 kg Bag"
                              className="min-h-10 w-full rounded-xl border border-ink-200 px-3 text-sm"
                            />
                          </label>
                          <label className="block">
                            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.packagingType')}</span>
                            <select
                              value={v.packagingType || 'unit'}
                              onChange={(e) => updateVariant(v.key, { packagingType: e.target.value })}
                              className="min-h-10 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
                            >
                              {PACKAGING_TYPES.map((pt) => (
                                <option key={pt} value={pt}>
                                  {pt}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="block">
                            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.unitsPerPack')}</span>
                            <input
                              type="number"
                              min="1"
                              value={v.unitsPerPack ?? '1'}
                              onChange={(e) => updateVariant(v.key, { unitsPerPack: e.target.value })}
                              className="min-h-10 w-full rounded-xl border border-ink-200 px-3 text-sm tabular"
                            />
                          </label>
                          <label className="block">
                            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.minOrderQty')}</span>
                            <input
                              type="number"
                              min="1"
                              value={v.minimumOrderQuantity ?? '1'}
                              onChange={(e) => updateVariant(v.key, { minimumOrderQuantity: e.target.value })}
                              className="min-h-10 w-full rounded-xl border border-ink-200 px-3 text-sm tabular"
                            />
                          </label>
                          <label className="block">
                            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.qtyIncrement')}</span>
                            <input
                              type="number"
                              min="1"
                              value={v.quantityIncrement ?? '1'}
                              onChange={(e) => updateVariant(v.key, { quantityIncrement: e.target.value })}
                              className="min-h-10 w-full rounded-xl border border-ink-200 px-3 text-sm tabular"
                            />
                          </label>
                          <label className="block">
                            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.wholesalePriceRupees')}</span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={v.wholesalePriceStr || ''}
                              onChange={(e) => updateVariant(v.key, { wholesalePriceStr: e.target.value })}
                              placeholder={v.priceStr || '0'}
                              className="min-h-10 w-full rounded-xl border border-ink-200 px-3 text-sm tabular"
                            />
                          </label>
                          <label className="block sm:col-span-2">
                            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.stockSourceSku')}</span>
                            <select
                              value={
                                v.stockSourceSku ||
                                (v.stockSourceVariantId
                                  ? variants.find((other) => other.id === v.stockSourceVariantId)?.sku || ''
                                  : '')
                              }
                              onChange={(e) =>
                                updateVariant(v.key, { stockSourceSku: e.target.value, stockSourceVariantId: null })
                              }
                              className="min-h-10 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
                            >
                              <option value="">{t('products.form.ownStockOption')}</option>
                              {variants
                                .filter((other) => other.key !== v.key && other.sku?.trim())
                                .map((other) => (
                                  <option key={other.key} value={other.sku.trim().toUpperCase()}>
                                    {other.sku.trim().toUpperCase()} ({other.label || other.unit})
                                  </option>
                                ))}
                            </select>
                          </label>
                          <div className="space-y-1">
                            <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-xs font-semibold text-ink-800">
                              <input
                                type="checkbox"
                                checked={Boolean(v.returnablePackagingEnabled)}
                                onChange={(e) =>
                                  updateVariant(v.key, {
                                    returnablePackagingEnabled: e.target.checked,
                                    crateDepositStr: e.target.checked ? v.crateDepositStr : '0',
                                  })
                                }
                                className="h-4 w-4 accent-brand-700"
                              />
                              {t('products.form.returnableCrate')}
                            </label>
                            {v.returnablePackagingEnabled && (
                              <input
                                type="text"
                                inputMode="decimal"
                                aria-label={t('products.form.crateDepositRupees')}
                                placeholder={t('products.form.crateDepositRupees')}
                                value={v.crateDepositStr || '0'}
                                onChange={(e) => updateVariant(v.key, { crateDepositStr: e.target.value })}
                                className="min-h-10 w-full rounded-xl border border-ink-200 px-3 text-sm tabular"
                              />
                            )}
                          </div>

                          {/* Bulk Pricing Tiers */}
                          <div className="sm:col-span-3 space-y-2 border-t border-ink-100 pt-2">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-ink-700">{t('products.form.bulkTiers')}</span>
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() =>
                                  updateVariant(v.key, {
                                    bulkPricingTiers: [...(v.bulkPricingTiers || []), { minQty: '5', priceStr: v.wholesalePriceStr || v.priceStr || '0' }],
                                  })
                                }
                              >
                                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                {t('products.form.addTier')}
                              </Button>
                            </div>
                            {(v.bulkPricingTiers || []).map((tier, tIdx) => (
                              <div key={tIdx} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2">
                                <input
                                  type="number"
                                  min="1"
                                  aria-label={t('products.form.tierMinQty')}
                                  placeholder={t('products.form.tierMinQty')}
                                  value={tier.minQty}
                                  onChange={(e) => {
                                    const nextTiers = (v.bulkPricingTiers || []).map((x, idx2) =>
                                      idx2 === tIdx ? { ...x, minQty: e.target.value } : x,
                                    );
                                    updateVariant(v.key, { bulkPricingTiers: nextTiers });
                                  }}
                                  className="min-h-10 rounded-xl border border-ink-200 px-3 text-sm tabular"
                                />
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  aria-label={t('products.form.tierPriceRupees')}
                                  placeholder={t('products.form.tierPriceRupees')}
                                  value={tier.priceStr}
                                  onChange={(e) => {
                                    const nextTiers = (v.bulkPricingTiers || []).map((x, idx2) =>
                                      idx2 === tIdx ? { ...x, priceStr: e.target.value } : x,
                                    );
                                    updateVariant(v.key, { bulkPricingTiers: nextTiers });
                                  }}
                                  className="min-h-10 rounded-xl border border-ink-200 px-3 text-sm tabular"
                                />
                                <button
                                  type="button"
                                  aria-label={t('common:remove')}
                                  onClick={() =>
                                    updateVariant(v.key, {
                                      bulkPricingTiers: (v.bulkPricingTiers || []).filter((_, idx2) => idx2 !== tIdx),
                                    })
                                  }
                                  className="grid h-10 w-10 place-items-center rounded-xl text-red-700 hover:bg-red-50"
                                >
                                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="grid gap-3 sm:grid-cols-3">
                      <label className="block">
                        <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.sku')} *</span>
                        <input
                          type="text"
                          value={v.sku}
                          onChange={(e) => updateVariant(v.key, { sku: e.target.value.toUpperCase() })}
                          required
                          className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.measure')}</span>
                        <select
                          value={v.measure}
                          onChange={(e) => {
                            const d = MEASURE_DEFAULTS[e.target.value];
                            updateVariant(v.key, {
                              measure: e.target.value,
                              baseUnit: d.baseUnit,
                              displayUnit: d.displayUnit,
                              ratePerStr: d.ratePerStr,
                              minQtyStr: d.minQtyStr,
                              stepQtyStr: d.stepQtyStr,
                              maxQtyStr: d.maxQtyStr,
                              presetsStr: d.presetsStr,
                            });
                          }}
                          className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
                        >
                          <option value="weight">{t('products.form.measureWeight')}</option>
                          <option value="volume">{t('products.form.measureVolume')}</option>
                          <option value="count">{t('products.form.measureCount')}</option>
                        </select>
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.displayUnit')}</span>
                        <select
                          value={v.displayUnit}
                          onChange={(e) => updateVariant(v.key, { displayUnit: e.target.value })}
                          className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
                        >
                          {MEASURE_DEFAULTS[v.measure].displayOptions.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.ratePrice')} *</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={v.ratePriceStr}
                          onChange={(e) => updateVariant(v.key, { ratePriceStr: e.target.value })}
                          required
                          className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.ratePer')} *</span>
                        <input
                          type="text"
                          value={v.ratePerStr}
                          onChange={(e) => updateVariant(v.key, { ratePerStr: e.target.value })}
                          required
                          className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.mrpRatePrice')}</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={v.mrpRatePriceStr}
                          onChange={(e) => updateVariant(v.key, { mrpRatePriceStr: e.target.value })}
                          className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.minQty')} *</span>
                        <input
                          type="text"
                          value={v.minQtyStr}
                          onChange={(e) => updateVariant(v.key, { minQtyStr: e.target.value })}
                          required
                          className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.stepQty')} *</span>
                        <input
                          type="text"
                          value={v.stepQtyStr}
                          onChange={(e) => updateVariant(v.key, { stepQtyStr: e.target.value })}
                          required
                          className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.maxQty')} *</span>
                        <input
                          type="text"
                          value={v.maxQtyStr}
                          onChange={(e) => updateVariant(v.key, { maxQtyStr: e.target.value })}
                          required
                          className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
                        />
                      </label>
                    </div>
                    <label className="block">
                      <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.presets')} *</span>
                      <input
                        type="text"
                        value={v.presetsStr}
                        onChange={(e) => updateVariant(v.key, { presetsStr: e.target.value })}
                        required
                        className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
                      />
                    </label>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {!v.id ? (
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.initialStock')}</span>
                          <input
                            type="text"
                            value={v.stockStr}
                            onChange={(e) => updateVariant(v.key, { stockStr: e.target.value })}
                            placeholder={v.displayUnit === 'kg' ? '25 kg' : '0'}
                            className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
                          />
                        </label>
                      ) : (
                        <p className="self-center text-xs font-semibold text-ink-700">
                          {t('products.form.currentStock', { stock: formatAdminStock(v.currentStock, v.baseUnit) })}
                        </p>
                      )}
                      <label className="block">
                        <span className="mb-1 block text-xs font-semibold text-ink-700">{t('products.form.lowStock')}</span>
                        <input
                          type="text"
                          value={v.lowStockStr}
                          onChange={(e) => updateVariant(v.key, { lowStockStr: e.target.value })}
                          placeholder={MEASURE_DEFAULTS[v.measure].lowStockStr}
                          className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
                        />
                      </label>
                    </div>
                    <div className="flex flex-wrap gap-4">
                      <label className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-ink-800">
                        <input
                          type="checkbox"
                          checked={v.allowCustomQty}
                          onChange={(e) => updateVariant(v.key, { allowCustomQty: e.target.checked })}
                          className="h-5 w-5 accent-brand-700"
                        />
                        {t('products.form.allowCustomQty')}
                      </label>
                      <label className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-ink-800">
                        <input
                          type="checkbox"
                          checked={v.isActive}
                          onChange={(e) => updateVariant(v.key, { isActive: e.target.checked })}
                          className="h-5 w-5 accent-brand-700"
                        />
                        {t('products.form.optionActive')}
                      </label>
                    </div>
                    <LoosePreviewBox draft={v} />
                  </div>
                )}
              </div>
            );
          })}
        </section>

        {err && (
          <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{err}</span>
          </p>
        )}

        <div className="sticky bottom-0 flex justify-end gap-2 border-t border-ink-100 bg-white pt-3">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('products.form.cancel')}
          </Button>
          <Button type="submit" loading={saving}>
            {saving ? t('products.form.saving') : t('products.form.save')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
