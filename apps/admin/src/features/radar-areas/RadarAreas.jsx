// @ts-check
import {
  adminDeleteRadarArea,
  adminListRadarAreas,
  adminPutRadarArea,
  ApiError,
} from '@vouch/api-client';
import { t } from '@vouch/i18n';
import { Button, Card, Input } from '@vouch/ui-web';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { uuidv7 } from '../../shared/lib/uuid7.js';

/** Geohash cells (6 or 7 characters) typed one per line, or separated by spaces or commas. */
const CELL = /^[0-9b-hjkmnp-z]{6,7}$/;

/** @param {string} text */
export function parseCells(text) {
  const cells = [...new Set(text.split(/[\s,]+/).filter(Boolean))];
  return { cells, bad: cells.filter((c) => !CELL.test(c)) };
}

/**
 * Phase 29 (ADR 0135; admins only): the named public areas of a campus that the Radar map shows
 * (a library, a canteen, a ground), each as geohash cells. Never a hostel or a home. Every change
 * is audited on the server; an area cannot move to another campus cluster.
 * @param {{ client: import('@vouch/api-client').ApiClient }} props
 */
export function RadarAreas({ client }) {
  const queryClient = useQueryClient();
  const [clusterId, setClusterId] = useState('');
  const [form, setForm] = useState({ id: uuidv7(), name: '', cells: '' });
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(false);
  const cluster = clusterId.trim();
  const list = useQuery({
    queryKey: ['admin', 'radar-areas', cluster],
    queryFn: () => adminListRadarAreas(client, { query: cluster ? { clusterId: cluster } : {} }),
  });
  /** @param {unknown} failure */
  const failed = (failure) =>
    setMessage(
      failure instanceof ApiError
        ? failure.message
        : t('admin.action.failed', { code: 'INTERNAL' }),
    );
  const reset = () => {
    setForm({ id: uuidv7(), name: '', cells: '' });
    setEditing(false);
  };
  const parsed = parseCells(form.cells);

  async function save() {
    setBusy(true);
    setMessage(null);
    try {
      await adminPutRadarArea(client, {
        params: { id: form.id },
        body: { clusterId: cluster, name: form.name.trim(), cells: parsed.cells },
      });
      setMessage(t('admin.radarAreas.saved', { name: form.name.trim() }));
      reset();
      await queryClient.invalidateQueries({ queryKey: ['admin', 'radar-areas'] });
    } catch (failure) {
      failed(failure);
    } finally {
      setBusy(false);
    }
  }

  /** @param {{ id: string, name: string }} area */
  async function remove(area) {
    if (!globalThis.confirm(t('admin.radarAreas.confirmRemove', { name: area.name }))) return;
    setBusy(true);
    setMessage(null);
    try {
      await adminDeleteRadarArea(client, { params: { id: area.id } });
      setMessage(t('admin.radarAreas.removed', { name: area.name }));
      if (form.id === area.id) reset();
      await queryClient.invalidateQueries({ queryKey: ['admin', 'radar-areas'] });
    } catch (failure) {
      failed(failure);
    } finally {
      setBusy(false);
    }
  }

  const ready =
    /^[0-9a-f-]{36}$/.test(cluster) &&
    form.name.trim().length > 0 &&
    parsed.cells.length > 0 &&
    parsed.cells.length <= 200 &&
    parsed.bad.length === 0;
  /** @type {Array<{ id: string, clusterId: string, name: string, cells: string[] }>} */
  const items = list.data?.items ?? [];
  return (
    <section aria-labelledby="radar-areas-title">
      <h1 id="radar-areas-title">{t('admin.radarAreas.title')}</h1>
      <p className="a-muted">{t('admin.radarAreas.body')}</p>
      <Card>
        <Input
          label={t('admin.radarAreas.cluster')}
          value={clusterId}
          onChange={(e) => setClusterId(e.target.value)}
        />
        <Input
          label={t('admin.radarAreas.name')}
          value={form.name}
          maxLength={80}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
        />
        <label className="v-field">
          <span className="v-field__label">{t('admin.radarAreas.cells')}</span>
          <textarea
            className="v-input"
            rows={4}
            value={form.cells}
            onChange={(e) => setForm({ ...form, cells: e.target.value })}
          />
        </label>
        {parsed.bad.length > 0 ? (
          <p role="alert">{t('admin.radarAreas.badCells', { cells: parsed.bad.join(', ') })}</p>
        ) : null}
        <div className="a-row">
          <Button disabled={!ready} loading={busy} onClick={() => void save()}>
            {editing ? t('admin.radarAreas.update') : t('admin.radarAreas.add')}
          </Button>
          {editing ? (
            <Button variant="ghost" onClick={reset}>
              {t('common.cancel')}
            </Button>
          ) : null}
        </div>
        {message ? <p role="status">{message}</p> : null}
      </Card>
      {list.isError ? <p role="alert">{t('admin.action.failed', { code: 'LIST' })}</p> : null}
      {list.isSuccess && items.length === 0 ? (
        <p className="a-muted">{t('admin.radarAreas.empty')}</p>
      ) : null}
      <ul>
        {items.map((area) => (
          <li key={area.id}>
            <strong>{area.name}</strong>{' '}
            <span className="a-muted">
              {t('admin.radarAreas.cellCount', { count: area.cells.length })} · {area.clusterId}
            </span>{' '}
            <Button
              variant="ghost"
              onClick={() => {
                setClusterId(area.clusterId);
                setForm({ id: area.id, name: area.name, cells: area.cells.join('\n') });
                setEditing(true);
              }}
            >
              {t('admin.radarAreas.edit')}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => void remove(area)}>
              {t('admin.radarAreas.remove')}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
