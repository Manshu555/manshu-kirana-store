import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { api, post } from '../../api/client.js';
import { Button } from '../../components/ui/Button.jsx';
import { useErrorText } from '../../hooks/useErrorText.js';
import { cn } from '../../utils/format.js';
import { useAdminToast } from './AdminToast.jsx';

export default function ImportExportPage() {
  const { t } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();

  const [type, setType] = useState('products');
  const [file, setFile] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [job, setJob] = useState(null);
  const [appliedCount, setAppliedCount] = useState(null);
  const [mode, setMode] = useState('safe_update');
  const [stockMode, setStockMode] = useState('set');
  const [onlyIfNoErrors, setOnlyIfNoErrors] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    document.title = t('pageTitle', { title: t('importExport.title') });
  }, [t]);

  const handlePreview = async (e) => {
    e.preventDefault();
    setErr('');
    setAppliedCount(null);
    if (!file) {
      setErr(t('errors:IMPORT_FILE_REQUIRED'));
      return;
    }
    setPreviewing(true);
    try {
      const form = new FormData();
      form.append('type', type);
      form.append('file', file);
      const res = await api.post('/admin/import/preview', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setJob(res.data.data.job);
    } catch (error) {
      setErr(errorText(error));
    } finally {
      setPreviewing(false);
    }
  };

  const handleApply = async () => {
    if (!job) return;
    setErr('');
    setApplying(true);
    try {
      const res = await post(`/admin/import/${job.id}/apply`, { mode, stockMode, onlyIfNoErrors });
      setJob(res.job);
      setAppliedCount(res.appliedCount);
      toast(t('importExport.appliedBanner', { count: res.appliedCount }));
    } catch (error) {
      setErr(errorText(error));
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-ink-900">{t('importExport.title')}</h1>
        <p className="mt-1 text-[15px] text-ink-500">{t('importExport.subtitle')}</p>
      </div>

      {/* 1. Templates */}
      <section className="space-y-3 rounded-2xl border border-ink-100 bg-white p-4">
        <h2 className="text-lg font-extrabold text-ink-900">{t('importExport.templatesTitle')}</h2>
        <div className="flex flex-wrap gap-2">
          {[
            ['/api/v1/admin/import/templates/products/xlsx', t('importExport.tplProductsXlsx')],
            ['/api/v1/admin/import/templates/products/csv', t('importExport.tplProductsCsv')],
            ['/api/v1/admin/import/templates/stock_price/xlsx', t('importExport.tplStockXlsx')],
            ['/api/v1/admin/import/templates/stock_price/csv', t('importExport.tplStockCsv')],
          ].map(([href, label]) => (
            <Button key={href} as="a" href={href} download variant="secondary" size="sm">
              <Download className="h-4 w-4" aria-hidden="true" />
              {label}
            </Button>
          ))}
        </div>
      </section>

      {/* 2. Upload & Preview */}
      <section className="space-y-4 rounded-2xl border border-ink-100 bg-white p-4">
        <h2 className="text-lg font-extrabold text-ink-900">{t('importExport.importTitle')}</h2>
        <form onSubmit={handlePreview} className="grid gap-3 sm:grid-cols-3 sm:items-end">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('importExport.importTypeLabel')}</span>
            <select
              value={type}
              onChange={(e) => setType(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
            >
              <option value="products">{t('importExport.typeProducts')}</option>
              <option value="stock_price">{t('importExport.typeStockPrice')}</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink-700">{t('importExport.chooseFile')}</span>
            <input
              type="file"
              accept=".xlsx,.csv"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="min-h-11 w-full rounded-xl border border-ink-200 bg-surface px-2 py-2 text-sm"
            />
          </label>
          <Button type="submit" loading={previewing}>
            <Upload className="h-4 w-4" aria-hidden="true" />
            {previewing ? t('importExport.previewing') : t('importExport.previewBtn')}
          </Button>
        </form>

        {err && (
          <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{err}</span>
          </p>
        )}

        {job && (
          <div className="space-y-4 border-t border-ink-100 pt-4">
            <div className="rounded-xl bg-surface p-3">
              <h3 className="font-extrabold text-ink-900">{t('importExport.summaryTitle', { file: job.fileName })}</h3>
              <p className="mt-1 text-sm font-semibold text-ink-700 tabular">{t('importExport.counts', job.summary)}</p>
              {job.warnings?.map((w, i) => (
                <p key={i} className="mt-1 text-xs font-semibold text-saffron-700">
                  {w}
                </p>
              ))}
            </div>

            {appliedCount !== null && (
              <div className="flex items-center gap-2 rounded-xl bg-brand-50 px-3 py-2 text-sm font-bold text-brand-900">
                <CheckCircle2 className="h-5 w-5 text-brand-700" aria-hidden="true" />
                <span>{t('importExport.appliedBanner', { count: appliedCount })}</span>
              </div>
            )}

            {job.status === 'previewed' && (
              <div className="grid gap-3 rounded-xl border border-ink-200 p-3 sm:grid-cols-3 sm:items-end">
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-ink-700">{t('importExport.modeLabel')}</span>
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value)}
                    className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
                  >
                    <option value="safe_update">{t('importExport.modeSafe')}</option>
                    <option value="create_update">{t('importExport.modeCreate')}</option>
                  </select>
                </label>
                {job.type === 'products' && (
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-ink-700">{t('importExport.stockModeLabel')}</span>
                    <select
                      value={stockMode}
                      onChange={(e) => setStockMode(e.target.value)}
                      className="min-h-11 w-full rounded-xl border border-ink-200 bg-white px-3 text-sm"
                    >
                      <option value="set">{t('importExport.stockSet')}</option>
                      <option value="adjust">{t('importExport.stockAdjust')}</option>
                    </select>
                  </label>
                )}
                <label className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold">
                  <input
                    type="checkbox"
                    checked={onlyIfNoErrors}
                    onChange={(e) => setOnlyIfNoErrors(e.target.checked)}
                    className="h-5 w-5 accent-brand-700"
                  />
                  {t('importExport.onlyIfNoErrors')}
                </label>
                <div className="flex flex-wrap gap-2 sm:col-span-3">
                  <Button onClick={handleApply} loading={applying}>
                    <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                    {applying ? t('importExport.applying') : t('importExport.applyBtn')}
                  </Button>
                  {job.summary.errors > 0 && (
                    <Button as="a" href={`/api/v1/admin/import/${job.id}/errors.csv`} download variant="secondary">
                      <Download className="h-4 w-4" aria-hidden="true" />
                      {t('importExport.downloadErrors')}
                    </Button>
                  )}
                </div>
              </div>
            )}

            <div className="max-h-80 space-y-1.5 overflow-y-auto">
              {(job.rows || []).slice(0, 100).map((r) => (
                <div
                  key={r.rowNumber}
                  className={cn(
                    'rounded-xl border px-3 py-2 text-xs',
                    r.action === 'error' ? 'border-red-200 bg-red-50' : 'border-ink-100 bg-white',
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                    <span>
                      Row {r.rowNumber} · {r.sku || '—'}
                    </span>
                    <span className="uppercase">{r.action}</span>
                  </div>
                  {r.diff && <p className="mt-0.5 text-ink-700">{r.diff}</p>}
                  {r.errors?.length > 0 && <p className="mt-0.5 text-red-800">{r.errors.join('; ')}</p>}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 3. Exports */}
      <section className="space-y-3 rounded-2xl border border-ink-100 bg-white p-4">
        <h2 className="text-lg font-extrabold text-ink-900">{t('importExport.exportsTitle')}</h2>
        <div className="flex flex-wrap gap-2">
          {[
            ['/api/v1/admin/export/products/xlsx', t('importExport.expProductsXlsx')],
            ['/api/v1/admin/export/products/csv', t('importExport.expProductsCsv')],
            ['/api/v1/admin/export/orders/xlsx', t('importExport.expOrdersXlsx')],
            ['/api/v1/admin/export/orders/csv', t('importExport.expOrdersCsv')],
            ['/api/v1/admin/export/inventory-movements.csv', t('importExport.expMovementsCsv')],
          ].map(([href, label]) => (
            <Button key={href} as="a" href={href} download variant="secondary" size="sm">
              <Download className="h-4 w-4" aria-hidden="true" />
              {label}
            </Button>
          ))}
        </div>
      </section>
    </div>
  );
}
