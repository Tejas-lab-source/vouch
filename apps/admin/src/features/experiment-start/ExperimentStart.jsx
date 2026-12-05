// @ts-check
import { adminStartExperiment, ApiError } from '@vouch/api-client';
import { t } from '@vouch/i18n';
import { Button, Card, Input } from '@vouch/ui-web';
import { useState } from 'react';

/**
 * Starts a ranking test (Phase 17, Stage 4, ADR 0062; admins only): the control (today's
 * settings) against one changed variant. The server checks every value and refuses a second
 * test while one runs; starting is audited. Stopping is in the "Ranking tests" panel.
 * @param {{ client: import('@vouch/api-client').ApiClient }} props
 */
export function ExperimentStart({ client }) {
  const [form, setForm] = useState({
    name: '',
    hypothesis: '',
    key: 'challenger',
    share: '50',
    config: '{"weightInterests": 0.6}',
  });
  const [message, setMessage] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(false);
  /** @param {keyof typeof form} key @param {string} value */
  const set = (key, value) => setForm({ ...form, [key]: value });

  async function start() {
    setMessage(null);
    /** @type {any} */
    let config;
    try {
      config = JSON.parse(form.config);
    } catch {
      setMessage(t('admin.experiment.badConfig'));
      return;
    }
    const share = Number(form.share);
    setBusy(true);
    try {
      await adminStartExperiment(client, {
        body: {
          name: form.name.trim(),
          hypothesis: form.hypothesis.trim(),
          variants: [
            { key: 'control', weight: 100 - share, config: {} },
            { key: form.key.trim(), weight: share, config },
          ],
        },
      });
      setMessage(t('admin.experiment.started'));
    } catch (failure) {
      setMessage(
        failure instanceof ApiError
          ? failure.message
          : t('admin.action.failed', { code: 'INTERNAL' }),
      );
    } finally {
      setBusy(false);
    }
  }

  const ready = form.name.trim().length >= 3 && form.key.trim() && Number(form.share) >= 1;
  return (
    <section aria-labelledby="experiment-title">
      <h1 id="experiment-title">{t('admin.experiment.title')}</h1>
      <p className="a-muted">{t('admin.experiment.body')}</p>
      <Card>
        <Input
          label={t('admin.experiment.name')}
          value={form.name}
          onChange={(e) => set('name', e.target.value)}
        />
        <Input
          label={t('admin.experiment.hypothesis')}
          value={form.hypothesis}
          onChange={(e) => set('hypothesis', e.target.value)}
        />
        <Input
          label={t('admin.experiment.key')}
          value={form.key}
          onChange={(e) => set('key', e.target.value)}
        />
        <Input
          label={t('admin.experiment.share')}
          value={form.share}
          inputMode="numeric"
          onChange={(e) => set('share', e.target.value)}
        />
        <Input
          label={t('admin.experiment.config')}
          value={form.config}
          onChange={(e) => set('config', e.target.value)}
        />
        <Button onClick={start} disabled={busy || !ready}>
          {t('admin.experiment.start')}
        </Button>
        {message ? <p role="status">{message}</p> : null}
      </Card>
    </section>
  );
}
