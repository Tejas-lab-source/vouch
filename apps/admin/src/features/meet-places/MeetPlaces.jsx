// @ts-check
import {
  adminCreateMeetPlace,
  adminListMeetPlaces,
  adminUpdateMeetPlace,
  ApiError,
} from '@vouch/api-client';
import { t } from '@vouch/i18n';
import { Button, Card, Input } from '@vouch/ui-web';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

const ICONS = /** @type {const} */ ([
  'pin',
  'cafe',
  'food',
  'library',
  'gate',
  'garden',
  'sports',
  'building',
]);

/** @typedef {{ id?: string, name: string, note: string, spot: string, icon: string, x: string, y: string, position: number, active: boolean }} PlaceForm */

/** @returns {PlaceForm} */
const blank = () => ({
  name: '',
  note: '',
  spot: '',
  icon: 'pin',
  x: '50',
  y: '50',
  position: 0,
  active: true,
});

/**
 * Phase 34 (admins only): the Meet here places of a campus: busy, public places only, never a
 * hostel or a home. Add, edit, reorder (Move up / Move down) and turn off; every change is audited
 * on the server. Pins are a percent of the campus map image in the repo; without an image the
 * app shows the list only. Do not enter real places for a college without the owner's go-ahead.
 * @param {{ client: import('@vouch/api-client').ApiClient }} props
 */
export function MeetPlaces({ client }) {
  const queryClient = useQueryClient();
  const [campusId, setCampusId] = useState('');
  const [form, setForm] = useState(blank);
  const [message, setMessage] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(false);
  const campus = campusId.trim();
  const list = useQuery({
    queryKey: ['admin', 'meet-places', campus],
    queryFn: () => adminListMeetPlaces(client, { query: campus ? { campusId: campus } : {} }),
  });
  const items = /** @type {any[]} */ (list.data?.items ?? []);
  /** @param {unknown} failure */
  const failed = (failure) =>
    setMessage(
      failure instanceof ApiError
        ? failure.message
        : t('admin.action.failed', { code: 'INTERNAL' }),
    );
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['admin', 'meet-places'] });

  /** @param {PlaceForm & { campusId: string }} place */
  async function write(place) {
    const body = {
      campusId: place.campusId,
      name: place.name.trim(),
      note: place.note.trim(),
      spot: place.spot.trim(),
      icon: /** @type {any} */ (place.icon),
      x: Number(place.x),
      y: Number(place.y),
      position: place.position,
      active: place.active,
    };
    if (place.id) await adminUpdateMeetPlace(client, { params: { id: place.id }, body });
    else await adminCreateMeetPlace(client, { body });
  }

  /** @param {() => Promise<unknown>} run */
  async function act(run) {
    setBusy(true);
    setMessage(null);
    try {
      await run();
      await refresh();
    } catch (failure) {
      failed(failure);
    } finally {
      setBusy(false);
    }
  }

  /** @param {any} p @returns {PlaceForm & { campusId: string }} */
  const asForm = (p) => ({
    id: p.id,
    campusId: p.campusId,
    name: p.name,
    note: p.note,
    spot: p.spot,
    icon: p.icon,
    x: String(p.x),
    y: String(p.y),
    position: p.position,
    active: p.active,
  });

  /** @param {number} index @param {-1 | 1} step */
  const move = (index, step) =>
    act(async () => {
      const a = items.at(index);
      const b = items.at(index + step);
      if (!a || !b) return;
      // Swap positions (ties are broken by name on the server, so give each its own number).
      await write({ ...asForm(a), position: index + step });
      await write({ ...asForm(b), position: index });
    });

  return (
    <Card>
      <h2>{t('admin.meet.title')}</h2>
      <p>{t('admin.meet.hint')}</p>
      <Input
        label={t('admin.meet.campus')}
        value={campusId}
        onChange={(e) => setCampusId(e.target.value)}
      />
      {message ? <p role="status">{message}</p> : null}
      {items.length === 0 ? <p>{t('admin.meet.empty')}</p> : null}
      <ul className="a-form" style={{ listStyle: 'none', padding: 0 }}>
        {items.map((p, index) => (
          <li key={p.id} className="a-row a-row--between" data-testid="meet-place-row">
            <span>
              <strong>{p.name}</strong> · {p.icon} · {p.x}%, {p.y}% ·{' '}
              {p.active ? t('admin.meet.active') : t('admin.meet.off')}
              {p.campusName ? ` · ${p.campusName}` : ''}
            </span>
            <span className="a-row">
              <Button variant="ghost" disabled={busy} onClick={() => setForm(asForm(p))}>
                {t('admin.meet.edit')}
              </Button>
              <Button
                variant="ghost"
                disabled={busy || index === 0}
                onClick={() => void move(index, -1)}
              >
                {t('admin.meet.up')}
              </Button>
              <Button
                variant="ghost"
                disabled={busy || index === items.length - 1}
                onClick={() => void move(index, 1)}
              >
                {t('admin.meet.down')}
              </Button>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => void act(() => write({ ...asForm(p), active: !p.active }))}
              >
                {p.active ? t('admin.meet.turnOff') : t('admin.meet.turnOn')}
              </Button>
            </span>
          </li>
        ))}
      </ul>
      <form
        className="a-form"
        onSubmit={(e) => {
          e.preventDefault();
          void act(async () => {
            await write({
              ...form,
              campusId: campus,
              position: form.id ? form.position : items.length,
            });
            setForm(blank());
          });
        }}
      >
        <Input
          label={t('admin.meet.name')}
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
        />
        <Input
          label={t('admin.meet.note')}
          value={form.note}
          onChange={(e) => setForm({ ...form, note: e.target.value })}
        />
        <Input
          label={t('admin.meet.spot')}
          value={form.spot}
          onChange={(e) => setForm({ ...form, spot: e.target.value })}
        />
        <label>
          {t('admin.meet.icon')}{' '}
          <select value={form.icon} onChange={(e) => setForm({ ...form, icon: e.target.value })}>
            {ICONS.map((i) => (
              <option key={i} value={i}>
                {i}
              </option>
            ))}
          </select>
        </label>
        <Input
          label={t('admin.meet.x')}
          value={form.x}
          onChange={(e) => setForm({ ...form, x: e.target.value })}
        />
        <Input
          label={t('admin.meet.y')}
          value={form.y}
          onChange={(e) => setForm({ ...form, y: e.target.value })}
        />
        <Button type="submit" loading={busy} disabled={!campus || !form.name.trim()}>
          {form.id ? t('admin.meet.save') : t('admin.meet.add')}
        </Button>
      </form>
    </Card>
  );
}
