import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Pencil, Plus, Tags, Trash2, Upload } from 'lucide-react';
import { api, del, get, post, put } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { CategoryIcon } from '../../components/ui/CategoryIcon.jsx';
import { CATEGORY_ICON_CHOICES } from '../../components/ui/GroceryIcons.jsx';
import { Modal } from '../../components/ui/Modal.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { EmptyState, ErrorState } from '../../components/ui/States.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';
import { cn } from '../../utils/format.js';
import { useAdminToast } from './AdminToast.jsx';

function CategoryModal({ open, category, categories, onClose, onSaved }) {
  const { t } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();
  const fileRef = useRef(null);
  const isEdit = Boolean(category?.id);

  const [name, setName] = useState('');
  const [nameHi, setNameHi] = useState('');
  const [shortLabel, setShortLabel] = useState('');
  const [shortLabelHi, setShortLabelHi] = useState('');
  const [description, setDescription] = useState('');
  const [descriptionHi, setDescriptionHi] = useState('');
  const [parent, setParent] = useState('');
  const [tileUrl, setTileUrl] = useState('');
  const [tilePublicId, setTilePublicId] = useState('');
  const [altEn, setAltEn] = useState('');
  const [altHi, setAltHi] = useState('');
  const [color, setColor] = useState('#EEF8F0');
  const [icon, setIcon] = useState('ShoppingBasket');
  const [sortOrder, setSortOrder] = useState('0');
  const [homeOrder, setHomeOrder] = useState('0');
  const [showOnHome, setShowOnHome] = useState(true);
  const [isActive, setIsActive] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open) return;
    setErr('');
    if (category) {
      setName(category.name || '');
      setNameHi(category.nameHi || '');
      setShortLabel(category.shortLabel || '');
      setShortLabelHi(category.shortLabelHi || '');
      setDescription(category.description || '');
      setDescriptionHi(category.descriptionHi || '');
      setParent(category.parent || '');
      setTileUrl(category.tileImage?.url || category.image || '');
      setTilePublicId(category.tileImage?.publicId || '');
      setAltEn(category.tileImage?.altEn || '');
      setAltHi(category.tileImage?.altHi || '');
      setColor(category.color || '#EEF8F0');
      setIcon(category.icon || 'ShoppingBasket');
      setSortOrder(String(category.sortOrder ?? 0));
      setHomeOrder(String(category.homeOrder ?? 0));
      setShowOnHome(category.showOnHome !== false);
      setIsActive(category.isActive !== false);
    } else {
      setName('');
      setNameHi('');
      setShortLabel('');
      setShortLabelHi('');
      setDescription('');
      setDescriptionHi('');
      setParent('');
      setTileUrl('');
      setTilePublicId('');
      setAltEn('');
      setAltHi('');
      setColor('#EEF8F0');
      setIcon('ShoppingBasket');
      setSortOrder('0');
      setHomeOrder('0');
      setShowOnHome(true);
      setIsActive(true);
    }
  }, [open, category?.id]);

  const handleUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    setErr('');
    try {
      const form = new FormData();
      form.append('image', file);
      const res = await api.post('/admin/uploads/image', form, { headers: { 'Content-Type': 'multipart/form-data' } });
      const uploaded = res.data.data;
      setTileUrl(uploaded.url);
      setTilePublicId(uploaded.publicId || '');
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
    const payload = {
      name: name.trim(),
      nameHi: nameHi.trim(),
      shortLabel: shortLabel.trim(),
      shortLabelHi: shortLabelHi.trim(),
      description: description.trim(),
      descriptionHi: descriptionHi.trim(),
      parent: parent || null,
      tileImage: { url: tileUrl.trim(), publicId: tilePublicId, altEn: altEn.trim(), altHi: altHi.trim() },
      image: tileUrl.trim(),
      color: color.trim() || '#EEF8F0',
      icon: icon.trim() || 'ShoppingBasket',
      sortOrder: Number.parseInt(sortOrder, 10) || 0,
      homeOrder: Number.parseInt(homeOrder, 10) || 0,
      showOnHome,
      isActive,
    };

    setSaving(true);
    try {
      if (isEdit) {
        await put(`/admin/categories/${category.id}`, payload);
        toast(t('categories.toast.updated'));
      } else {
        await post('/admin/categories', payload);
        toast(t('categories.toast.created'));
      }
      onSaved();
      onClose();
    } catch (error) {
      setErr(errorText(error));
    } finally {
      setSaving(false);
    }
  };

  const parentChoices = categories.filter((c) => c.id !== category?.id);
  const inUse = (category?.productCount || 0) > 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? t('categories.form.editTitle') : t('categories.form.createTitle')}
      className="sm:max-w-2xl"
    >
      <form onSubmit={submit} className="max-h-[78vh] space-y-4 overflow-y-auto pr-1">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-700">{t('categories.form.nameEn')} *</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-[15px]"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-700">{t('categories.form.nameHi')}</span>
            <input
              type="text"
              value={nameHi}
              onChange={(e) => setNameHi(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-[15px]"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-700">{t('categories.form.shortLabelEn')}</span>
            <input
              type="text"
              maxLength={20}
              value={shortLabel}
              onChange={(e) => setShortLabel(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-[15px]"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-700">{t('categories.form.shortLabelHi')}</span>
            <input
              type="text"
              maxLength={20}
              value={shortLabelHi}
              onChange={(e) => setShortLabelHi(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-[15px]"
            />
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-700">{t('categories.form.descriptionEn')}</span>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-xl border border-ink-200 p-3 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-700">{t('categories.form.descriptionHi')}</span>
            <textarea
              rows={2}
              value={descriptionHi}
              onChange={(e) => setDescriptionHi(e.target.value)}
              className="w-full rounded-xl border border-ink-200 p-3 text-sm"
            />
          </label>
        </div>

        <div className="space-y-2 rounded-2xl border border-ink-200 bg-surface p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-bold text-ink-900">{t('categories.form.tileImageUrl')}</span>
            <div>
              <input ref={fileRef} type="file" accept="image/*" onChange={handleUpload} className="sr-only" />
              <Button type="button" variant="secondary" size="sm" loading={uploading} onClick={() => fileRef.current?.click()}>
                <Upload className="h-4 w-4" aria-hidden="true" />
                {t('categories.form.uploadTilePhoto')}
              </Button>
            </div>
          </div>
          <input
            type="url"
            value={tileUrl}
            onChange={(e) => setTileUrl(e.target.value)}
            placeholder="https://..."
            className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
          />
          <div className="grid gap-2 sm:grid-cols-2">
            <input
              type="text"
              placeholder={t('categories.form.altEn')}
              value={altEn}
              onChange={(e) => setAltEn(e.target.value)}
              className="min-h-11 rounded-xl border border-ink-200 bg-white px-3 text-sm"
            />
            <input
              type="text"
              placeholder={t('categories.form.altHi')}
              value={altHi}
              onChange={(e) => setAltHi(e.target.value)}
              className="min-h-11 rounded-xl border border-ink-200 bg-white px-3 text-sm"
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-4">
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('categories.form.parent')}</span>
            <select
              value={parent}
              onChange={(e) => setParent(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
            >
              <option value="">{t('categories.form.noParent')}</option>
              {parentChoices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('categories.form.sortOrder')}</span>
            <input
              type="number"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('categories.form.homeOrder')}</span>
            <input
              type="number"
              value={homeOrder}
              onChange={(e) => setHomeOrder(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
            />
          </label>
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('categories.form.color')}</span>
            <input
              type="text"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
            />
          </label>
          <div className="sm:col-span-2">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-ink-700">{t('categories.form.icon')}</span>
              <div className="flex items-center gap-2">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-ink-200 bg-surface">
                  <CategoryIcon name={icon} className="h-6 w-6" />
                </span>
                <input
                  type="text"
                  value={icon}
                  onChange={(e) => setIcon(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-ink-200 px-3 text-sm"
                />
              </div>
            </label>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {CATEGORY_ICON_CHOICES.map((choice) => (
                <button
                  key={choice}
                  type="button"
                  title={choice}
                  aria-label={choice}
                  aria-pressed={icon === choice}
                  onClick={() => setIcon(choice)}
                  className={cn(
                    'grid h-11 w-11 place-items-center rounded-xl border transition',
                    icon === choice ? 'border-brand-700 bg-brand-50' : 'border-ink-200 bg-white hover:border-ink-300',
                  )}
                >
                  <CategoryIcon name={choice} className="h-5 w-5" />
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-4">
          <label className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-ink-800">
            <input
              type="checkbox"
              checked={showOnHome}
              onChange={(e) => setShowOnHome(e.target.checked)}
              className="h-5 w-5 accent-brand-700"
            />
            {t('categories.form.showOnHome')}
          </label>
          <label className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-ink-800">
            <input
              type="checkbox"
              checked={isActive}
              disabled={inUse && isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-5 w-5 accent-brand-700"
            />
            {t('categories.form.isActive')}
          </label>
        </div>
        {inUse && <p className="text-xs text-ink-600">{t('categories.deleteBlocked')}</p>}

        {err && (
          <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{err}</span>
          </p>
        )}

        <div className="flex justify-end gap-2 border-t border-ink-100 pt-3">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('products.form.cancel')}
          </Button>
          <Button type="submit" loading={saving}>
            {t('categories.form.save')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export default function CategoriesPage() {
  const { t } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();
  const [state, setState] = useState({ status: 'loading', items: [], error: null });
  const [modalTarget, setModalTarget] = useState(null);

  useEffect(() => {
    document.title = t('pageTitle', { title: t('categories.title') });
  }, [t]);

  const load = useCallback(async () => {
    setState((s) => ({ ...s, status: s.items.length ? 'ready' : 'loading', error: null }));
    try {
      const res = await get('/admin/categories');
      setState({ status: 'ready', items: res.items || [], error: null });
    } catch (err) {
      setState({ status: 'error', items: [], error: err });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const remove = async (cat) => {
    try {
      await del(`/admin/categories/${cat.id}`);
      toast(t('categories.toast.deleted'));
      load();
    } catch (err) {
      toast(errorText(err), 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-ink-900">{t('categories.title')}</h1>
          <p className="mt-1 text-[15px] text-ink-500">{t('categories.subtitle')}</p>
        </div>
        <Button onClick={() => setModalTarget({ mode: 'new' })}>
          <Plus className="h-5 w-5" aria-hidden="true" />
          {t('categories.add')}
        </Button>
      </div>

      {state.status === 'loading' && !state.items.length && (
        <div role="status" aria-label={t('categories.loading')} className="space-y-3">
          {[1, 2, 3].map((n) => (
            <Skeleton key={n} className="h-20 rounded-2xl" />
          ))}
        </div>
      )}

      {state.status === 'error' && (
        <ErrorState message={`${t('categories.loadFailed')} ${errorText(state.error)}`} onRetry={load} />
      )}

      {state.status === 'ready' && state.items.length === 0 && (
        <EmptyState icon={Tags} title={t('categories.emptyTitle')} message={t('categories.emptyMessage')} />
      )}

      {state.items.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2">
          {state.items.map((c) => {
            const thumb = c.tileImage?.url || c.image;
            const locked = c.productCount > 0 || c.childCount > 0;
            return (
              <article key={c.id} className="flex items-center justify-between gap-3 rounded-2xl border border-ink-100 bg-white p-4">
                <div className="flex min-w-0 items-center gap-3">
                  {thumb ? (
                    <img src={thumb} alt="" className="h-14 w-14 shrink-0 rounded-xl border border-ink-100 object-cover" />
                  ) : (
                    <span
                      className="grid h-14 w-14 shrink-0 place-items-center rounded-xl border border-ink-100 text-ink-700"
                      style={{ backgroundColor: c.color || '#EEF8F0' }}
                    >
                      <Tags className="h-6 w-6" aria-hidden="true" />
                    </span>
                  )}
                  <div className="min-w-0">
                    <h2 className="font-extrabold text-ink-900">
                      {c.name} {c.nameHi ? <span className="font-medium text-ink-600">({c.nameHi})</span> : null}
                    </h2>
                    <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
                      <span className="rounded-full bg-ink-100 px-2.5 py-0.5 font-semibold text-ink-700">
                        {t('categories.productCount', { count: c.productCount })}
                      </span>
                      {c.showOnHome && (
                        <span className="rounded-full bg-brand-100 px-2.5 py-0.5 font-semibold text-brand-800">
                          {t('categories.showOnHome')}
                        </span>
                      )}
                      {!c.isActive && (
                        <span className="rounded-full bg-red-100 px-2.5 py-0.5 font-semibold text-red-800">
                          {t('categories.hiddenBadge')}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button variant="secondary" size="sm" onClick={() => setModalTarget({ mode: 'edit', category: c })}>
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                    {t('categories.edit')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={locked}
                    title={locked ? t('categories.deleteBlocked') : undefined}
                    onClick={() => remove(c)}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    {t('categories.delete')}
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <CategoryModal
        open={Boolean(modalTarget)}
        category={modalTarget?.category || null}
        categories={state.items}
        onClose={() => setModalTarget(null)}
        onSaved={load}
      />
    </div>
  );
}
