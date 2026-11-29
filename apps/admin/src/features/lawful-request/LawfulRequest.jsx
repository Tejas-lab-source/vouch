// @ts-check
import { adminCreateLawfulRequest, adminGetLawfulPackage, ApiError } from '@vouch/api-client';
import { t } from '@vouch/i18n';
import { Button, Card, Input } from '@vouch/ui-web';
import { useState } from 'react';

const SCOPES = /** @type {const} */ (['account', 'contact', 'profile', 'activity', 'moderation']);

/**
 * Lawful requests (Phase 15A, ADR 0036; admins only): record a request (a legal hold starts at
 * once) and download an approved package. Approving, rejecting and closing are in the
 * "Lawful requests" panel, by a different admin. The package is saved as a file and never
 * shown on screen; it carries the watermark.
 * @param {{ client: import('@vouch/api-client').ApiClient }} props
 */
export function LawfulRequest({ client }) {
  const [form, setForm] = useState({ userId: '', authority: '', reference: '', legalBasis: '' });
  const [scope, setScope] = useState(/** @type {string[]} */ (['account']));
  const [message, setMessage] = useState(/** @type {string | null} */ (null));
  const [requestId, setRequestId] = useState('');
  const [busy, setBusy] = useState(false);
  /** @param {keyof typeof form} key @param {string} value */
  const set = (key, value) => setForm({ ...form, [key]: value });
  /** @param {unknown} failure */
  const failed = (failure) =>
    setMessage(
      failure instanceof ApiError
        ? failure.message
        : t('admin.action.failed', { code: 'INTERNAL' }),
    );

  async function record() {
    setBusy(true);
    setMessage(null);
    try {
      const created = await adminCreateLawfulRequest(client, {
        body: { ...form, scope: /** @type {any} */ (scope) },
      });
      setRequestId(created.requestId);
      setMessage(t('admin.lawful.recorded', { id: created.requestId }));
    } catch (failure) {
      failed(failure);
    } finally {
      setBusy(false);
    }
  }

  async function download() {
    setBusy(true);
    setMessage(null);
    try {
      const pkg = await adminGetLawfulPackage(client, { params: { id: requestId.trim() } });
      const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = globalThis.document.createElement('a');
      a.href = url;
      a.download = `vouch-lawful-${requestId.trim()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setMessage(t('admin.lawful.downloaded', { until: pkg.expiresAt }));
    } catch (failure) {
      failed(failure);
    } finally {
      setBusy(false);
    }
  }

  const ready =
    form.userId.trim() && form.authority.trim() && form.reference.trim() && form.legalBasis.trim();
  return (
    <section aria-labelledby="lawful-title">
      <h1 id="lawful-title">{t('admin.lawful.title')}</h1>
      <p className="a-muted">{t('admin.lawful.body')}</p>
      <Card>
        <Input
          label={t('admin.users.id')}
          value={form.userId}
          onChange={(e) => set('userId', e.target.value)}
        />
        <Input
          label={t('admin.lawful.authority')}
          value={form.authority}
          onChange={(e) => set('authority', e.target.value)}
        />
        <Input
          label={t('admin.lawful.reference')}
          value={form.reference}
          onChange={(e) => set('reference', e.target.value)}
        />
        <Input
          label={t('admin.lawful.basis')}
          value={form.legalBasis}
          onChange={(e) => set('legalBasis', e.target.value)}
        />
        <fieldset>
          <legend>{t('admin.lawful.scope')}</legend>
          {SCOPES.map((s) => (
            <label key={s} className="a-check">
              <input
                type="checkbox"
                checked={scope.includes(s)}
                onChange={() =>
                  setScope(scope.includes(s) ? scope.filter((x) => x !== s) : [...scope, s])
                }
              />
              {s}
            </label>
          ))}
        </fieldset>
        <Button
          disabled={!ready || scope.length === 0}
          loading={busy}
          onClick={() => void record()}
        >
          {t('admin.lawful.record')}
        </Button>
      </Card>
      <Card>
        <Input
          label={t('admin.lawful.requestId')}
          value={requestId}
          onChange={(e) => setRequestId(e.target.value)}
        />
        <Button
          variant="secondary"
          disabled={!requestId.trim()}
          loading={busy}
          onClick={() => void download()}
        >
          {t('admin.lawful.download')}
        </Button>
      </Card>
      {message ? <p role="status">{message}</p> : null}
    </section>
  );
}
