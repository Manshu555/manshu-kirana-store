import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, Link2, Plus, Unlink, UserCheck, UserX } from 'lucide-react';
import { patch, post } from '../../../api/client.js';
import { Button } from '../../../components/ui/Button.jsx';
import { EmptyState } from '../../../components/ui/States.jsx';
import { useErrorText } from '../../../hooks/useErrorText.js';
import { cn } from '../../../utils/format.js';
import { useAdminToast } from '../AdminToast.jsx';

/** Delivery people: add, deactivate, and link their Telegram with a one-time link. */
export function DeliveryPeoplePanel({ people, onChanged }) {
  const { t } = useTranslation('admin');
  const errorText = useErrorText();
  const toast = useAdminToast();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(null);
  const [links, setLinks] = useState({}); // id -> { link, expiresAt }

  const run = async (key, fn, okText) => {
    setBusy(key);
    try {
      const res = await fn();
      if (okText) toast(okText);
      await onChanged?.();
      return res;
    } catch (err) {
      toast(errorText(err), 'error');
      return null;
    } finally {
      setBusy(null);
    }
  };

  const add = async (e) => {
    e.preventDefault();
    const res = await run('add', () => post('/admin/delivery-persons', { name: name.trim(), phone: phone.trim() }), t('routes.people.toastAdded', { name: name.trim() }));
    if (res) {
      setName('');
      setPhone('');
    }
  };

  const getLink = async (p) => {
    const res = await run(`link:${p.id}`, () => post(`/admin/delivery-persons/${p.id}/link-code`, {}));
    if (res) setLinks((l) => ({ ...l, [p.id]: res }));
  };

  const copy = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(t('routes.people.copied'));
    } catch {
      toast(t('routes.people.copyFailed'), 'error');
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section aria-labelledby="people-list">
        <h2 id="people-list" className="text-lg font-bold text-ink-900">{t('routes.people.title')}</h2>
        <p className="text-sm text-ink-500">{t('routes.people.hint')}</p>
        {people.length === 0 && <EmptyState title={t('routes.people.emptyTitle')} message={t('routes.people.emptyMessage')} />}
        <ul className="mt-3 space-y-2">
          {people.map((p) => (
            <li key={p.id} className={cn('rounded-2xl border border-ink-200 bg-white p-3', !p.active && 'opacity-70')}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="text-sm">
                  <p className="font-semibold text-ink-900">
                    {p.name} {!p.active && <span className="ml-1 rounded-full bg-ink-100 px-2 text-xs font-normal text-ink-700">{t('routes.people.inactive')}</span>}
                  </p>
                  <p className="text-ink-600">{p.phone || '—'}</p>
                  <p className={p.telegramLinked ? 'text-brand-800' : 'text-amber-800'}>
                    {p.telegramLinked ? t('routes.people.linked', { user: p.telegramUsername ? `@${p.telegramUsername}` : '' }) : t('routes.people.notLinked')}
                  </p>
                  {p.activeRoute && <p className="text-ink-700">{t('routes.people.onRoute', { id: p.activeRoute.routeId })}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {p.active && (
                    <Button variant="secondary" size="sm" onClick={() => getLink(p)} loading={busy === `link:${p.id}`}>
                      <Link2 className="h-4 w-4" aria-hidden="true" />
                      {p.telegramLinked ? t('routes.people.relink') : t('routes.people.getLink')}
                    </Button>
                  )}
                  {p.telegramLinked && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => window.confirm(t('routes.people.confirmUnlink', { name: p.name })) && run(`unlink:${p.id}`, () => patch(`/admin/delivery-persons/${p.id}`, { unlinkTelegram: true }), t('routes.people.toastUnlinked'))}
                      loading={busy === `unlink:${p.id}`}
                    >
                      <Unlink className="h-4 w-4" aria-hidden="true" />
                      {t('routes.people.unlink')}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => run(`active:${p.id}`, () => patch(`/admin/delivery-persons/${p.id}`, { active: !p.active }), p.active ? t('routes.people.toastDeactivated') : t('routes.people.toastActivated'))}
                    loading={busy === `active:${p.id}`}
                  >
                    {p.active ? <UserX className="h-4 w-4" aria-hidden="true" /> : <UserCheck className="h-4 w-4" aria-hidden="true" />}
                    {p.active ? t('routes.people.deactivate') : t('routes.people.activate')}
                  </Button>
                </div>
              </div>
              {links[p.id] && (
                <div className="mt-3 rounded-xl bg-brand-50 p-3 text-sm">
                  <p className="text-ink-800">{t('routes.people.linkHint', { time: new Date(links[p.id].expiresAt).toLocaleTimeString() })}</p>
                  <div className="mt-2 flex items-center gap-2">
                    <code className="min-w-0 flex-1 truncate rounded-lg bg-white px-2 py-1">{links[p.id].link}</code>
                    <Button variant="secondary" size="sm" onClick={() => copy(links[p.id].link)} aria-label={t('routes.people.copy')}>
                      <Copy className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>

      <form onSubmit={add} className="space-y-3 self-start rounded-2xl border border-ink-200 bg-white p-4" aria-labelledby="people-add">
        <h2 id="people-add" className="text-lg font-bold text-ink-900">{t('routes.people.addTitle')}</h2>
        <label className="block text-sm font-medium text-ink-800">
          {t('routes.people.name')}
          <input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={60} className="mt-1 min-h-11 w-full rounded-xl border border-ink-200 px-3" />
        </label>
        <label className="block text-sm font-medium text-ink-800">
          {t('routes.people.phone')}
          <input value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} inputMode="numeric" pattern="[6-9][0-9]{9}" className="mt-1 min-h-11 w-full rounded-xl border border-ink-200 px-3" />
        </label>
        <Button type="submit" loading={busy === 'add'} disabled={name.trim().length < 2}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          {t('routes.people.add')}
        </Button>
      </form>
    </div>
  );
}
