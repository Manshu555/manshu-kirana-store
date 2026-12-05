import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Check, MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import { del, get, patch, post } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { EmptyState, ErrorState } from '../../components/ui/States.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';
import { AddressForm } from './AddressForm.jsx';

export default function AddressesPage() {
  const { t } = useTranslation('account');
  const errorText = useErrorText();
  const user = useSelector((s) => s.auth.user);

  const [addresses, setAddresses] = useState([]);
  const [status, setStatus] = useState('loading');
  const [loadError, setLoadError] = useState(null);
  const [editing, setEditing] = useState(null); // null | 'new' | address object
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState(null);

  useEffect(() => {
    document.title = t('common:pageTitle', { title: t('addresses.title') });
  }, [t]);

  const fetchList = useCallback(async () => {
    setStatus('loading');
    setLoadError(null);
    try {
      const data = await get('/users/me/addresses');
      setAddresses(data.addresses || []);
      setStatus('succeeded');
    } catch (e) {
      setLoadError(e);
      setStatus('failed');
    }
  }, []);

  useEffect(() => {
    fetchList();
  }, [fetchList]);

  const handleSave = async (payload) => {
    setFormError(null);
    setSubmitting(true);
    try {
      const data =
        editing && editing !== 'new'
          ? await patch(`/users/me/addresses/${editing.id}`, payload)
          : await post('/users/me/addresses', payload);
      setAddresses(data.addresses || []);
      setEditing(null);
    } catch (e) {
      setFormError(e);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDefault = async (id) => {
    try {
      const data = await patch(`/users/me/addresses/${id}/default`);
      setAddresses(data.addresses || []);
    } catch (e) {
      setFormError(e);
    }
  };

  const handleDelete = async (id) => {
    try {
      const data = await del(`/users/me/addresses/${id}`);
      setAddresses(data.addresses || []);
    } catch (e) {
      setFormError(e);
    }
  };

  return (
    <div className="container-page py-6 sm:py-8">
      <div className="mx-auto max-w-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Link to="/account" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              {t('addresses.backToAccount')}
            </Link>
            <h1 className="text-2xl font-extrabold text-ink-900">{t('addresses.title')}</h1>
          </div>
          {editing === null && addresses.length > 0 && (
            <Button onClick={() => { setFormError(null); setEditing('new'); }} size="md">
              <Plus className="h-5 w-5" aria-hidden="true" />
              {t('addresses.addNew')}
            </Button>
          )}
        </div>

        {editing !== null && (
          <div className="mt-5 rounded-3xl border border-ink-100 bg-white p-5 shadow-[var(--shadow-card)] sm:p-6">
            <h2 className="mb-4 text-lg font-bold text-ink-900">
              {editing === 'new' ? t('addresses.addNew') : t('addresses.editTitle')}
            </h2>
            <AddressForm
              initial={editing === 'new' ? null : editing}
              defaultName={user?.name}
              defaultPhone={user?.phone}
              submitting={submitting}
              error={formError}
              onSubmit={handleSave}
              onCancel={() => {
                setEditing(null);
                setFormError(null);
              }}
            />
          </div>
        )}

        <div className="mt-5 space-y-3">
          {status === 'failed' ? (
            <ErrorState message={errorText(loadError)} onRetry={fetchList} />
          ) : status === 'loading' ? (
            <div className="h-32 animate-pulse rounded-2xl bg-white" />
          ) : addresses.length === 0 && editing === null ? (
            <EmptyState
              icon={MapPin}
              title={t('addresses.emptyTitle')}
              message={t('addresses.emptyText')}
              action={
                <Button onClick={() => setEditing('new')}>
                  <Plus className="h-5 w-5" aria-hidden="true" />
                  {t('addresses.addNew')}
                </Button>
              }
            />
          ) : (
            addresses.map((a) => (
              <div
                key={a.id}
                className="rounded-2xl border border-ink-100 bg-white p-4 shadow-[var(--shadow-card)] sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-ink-100 px-3 py-0.5 text-xs font-bold text-ink-800">
                        {t(`addresses.labels.${a.label}`, { defaultValue: a.label })}
                      </span>
                      {a.isDefault && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-brand-100 px-3 py-0.5 text-xs font-bold text-brand-800">
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          {t('addresses.defaultBadge')}
                        </span>
                      )}
                    </div>
                    <p className="mt-2 font-bold text-ink-900">
                      {a.name} · <span className="tabular">{a.phone}</span>
                    </p>
                    <p className="mt-1 text-[15px] text-ink-700">
                      {a.line1}
                      {a.line2 ? `, ${a.line2}` : ''}
                      {a.landmark ? ` (${a.landmark})` : ''}
                    </p>
                    <p className="text-[15px] text-ink-700">
                      {a.city} — <span className="font-semibold tabular">{a.pincode}</span>
                    </p>
                    {a.deliveryInstructions && (
                      <p className="mt-1 text-sm text-ink-500">{a.deliveryInstructions}</p>
                    )}
                    {a.serviceability?.active && (
                      <p
                        className={`mt-2 inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          a.serviceability.deliverable ? 'bg-brand-100 text-brand-800' : 'bg-red-100 text-red-800'
                        }`}
                      >
                        {a.serviceability.code === 'LOCATION_REQUIRED'
                          ? t('checkout:address.geo.pinMissing')
                          : a.serviceability.deliverable
                            ? t('checkout:address.geo.inside', { distance: a.serviceability.distanceKm })
                            : t('checkout:address.geo.outside', { distance: a.serviceability.distanceKm })}
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-2">
                  {!a.isDefault && (
                    <Button variant="secondary" size="sm" onClick={() => handleDefault(a.id)}>
                      {t('addresses.setDefault')}
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setFormError(null);
                      setEditing(a);
                    }}
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                    {t('addresses.edit')}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => handleDelete(a.id)}>
                    <Trash2 className="h-4 w-4 text-red-700" aria-hidden="true" />
                    {t('addresses.delete')}
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
