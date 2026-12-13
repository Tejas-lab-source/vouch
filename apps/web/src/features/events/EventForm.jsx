// @ts-check
import {
  blankEventForm,
  eventErrorKind,
  eventFormProblem,
  useCreateEvent,
  useEventsConfig,
  useEventUpload,
  useUpdateEvent,
} from '@vouch/features-core';
import { t, tx } from '@vouch/i18n';
import { Button, Input } from '@vouch/ui-web';
import { useState } from 'react';

/** `datetime-local` value from an ISO string, in local time. @param {string} iso */
const toLocalInput = (iso) => {
  const d = new Date(iso);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

/**
 * Create or edit an event. A private venue's address is sent once, stored encrypted, and never
 * read back here (an edit asks for it again). Text is checked by the server; contacts and
 * payment IDs are not allowed.
 * Phase 26 (stage E): with `clubId`, a new event is the club's (its page names the club).
 * @param {{ event?: any, clubId?: string, onDone: (result: { status: string } | null) => void }} props
 */
export function EventForm({ event, clubId, onDone }) {
  const config = useEventsConfig();
  const create = useCreateEvent();
  const update = useUpdateEvent();
  const [form, setForm] = useState(() =>
    event
      ? {
          ...blankEventForm(),
          title: event.title,
          category: event.category,
          description: event.description,
          rules: event.rules,
          startsAt: event.startsAt,
          endsAt: event.endsAt,
          venueType: event.venueType,
          address: event.venueType === 'public' ? (event.address ?? '') : '',
          capacity: event.capacity,
          cost: event.cost,
          alcohol: event.alcohol,
          minAge: event.minAge,
          womenOnly: event.womenOnly,
          audience: event.audience,
          autoApprove: event.autoApprove,
          // Left out: the current cover stays unless the host picks another or removes it.
          coverUploadId: undefined,
        }
      : blankEventForm(),
  );
  const [problem, setProblem] = useState(/** @type {string | null} */ (null));
  const cover = useEventUpload();
  const [coverNote, setCoverNote] = useState(/** @type {string | null} */ (null));
  const shownCover = form.coverUploadId === undefined ? (event?.coverUrl ?? null) : null;
  const data = config.data;
  const categories = (data?.categories ?? []).filter((/** @type {any} */ c) => c.available);
  const busy = create.isPending || update.isPending || cover.isPending;
  const error = create.error ?? update.error;
  const kind = error ? eventErrorKind(error) : null;

  /** @param {Partial<typeof form>} patch */
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const submit = () => {
    const found = eventFormProblem(form);
    setProblem(found);
    if (found) return;
    const payload = { ...form, autoApprove: form.venueType === 'public' && form.autoApprove };
    const done = (/** @type {any} */ res) => onDone(res);
    if (event) update.mutate({ eventId: event.eventId, event: payload }, { onSuccess: done });
    else create.mutate({ event: payload, clubId }, { onSuccess: done });
  };

  return (
    <form
      className="w-stack"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <h1 className="w-title">{t(event ? 'events.form.edit' : 'events.form.title')}</h1>
      <p className="w-muted">{t('events.form.noContacts')}</p>
      <Input
        label={t('events.form.name')}
        value={form.title}
        maxLength={80}
        onChange={(e) => set({ title: e.target.value })}
      />
      <label className="w-stack">
        {t('events.form.category')}
        <select
          className="v-input"
          value={form.category}
          onChange={(e) => set({ category: e.target.value })}
        >
          <option value="" />
          {categories.map((/** @type {any} */ c) => (
            <option key={c.key} value={c.key}>
              {c.emoji} {c.label}
            </option>
          ))}
        </select>
      </label>
      <label className="w-stack">
        {t('events.form.description')}
        <textarea
          className="v-input"
          rows={4}
          maxLength={1500}
          value={form.description}
          onChange={(e) => set({ description: e.target.value })}
        />
      </label>
      <label className="w-stack">
        {t('events.form.rules')}
        <textarea
          className="v-input"
          rows={3}
          maxLength={600}
          value={form.rules}
          onChange={(e) => set({ rules: e.target.value })}
        />
      </label>
      <Input
        type="datetime-local"
        label={t('events.form.starts')}
        value={toLocalInput(form.startsAt)}
        onChange={(e) =>
          e.target.value && set({ startsAt: new Date(e.target.value).toISOString() })
        }
      />
      <Input
        type="datetime-local"
        label={t('events.form.ends')}
        value={toLocalInput(form.endsAt)}
        onChange={(e) => e.target.value && set({ endsAt: new Date(e.target.value).toISOString() })}
      />
      <fieldset className="w-fieldset">
        <legend>{t('events.form.venue')}</legend>
        <label className="w-row">
          <input
            type="radio"
            name="venue"
            checked={form.venueType === 'public'}
            onChange={() => set({ venueType: 'public' })}
          />
          {t('events.form.venuePublic')}
        </label>
        {data?.privateVenues ? (
          <label className="w-row">
            <input
              type="radio"
              name="venue"
              checked={form.venueType === 'private'}
              onChange={() => set({ venueType: 'private', autoApprove: false })}
            />
            {t('events.form.venuePrivate')}
          </label>
        ) : null}
      </fieldset>
      <label className="w-stack">
        {t('events.form.locality')}
        <select
          className="v-input"
          value={form.localityId}
          onChange={(e) => set({ localityId: e.target.value })}
        >
          <option value="" />
          {(data?.localities ?? []).map((/** @type {any} */ l) => (
            <option key={l.id} value={l.id}>
              {l.name}, {l.city}
            </option>
          ))}
        </select>
      </label>
      <Input
        label={t('events.form.address')}
        hint={form.venueType === 'private' ? t('events.form.addressHint') : undefined}
        value={form.address}
        maxLength={300}
        autoComplete="off"
        onChange={(e) => set({ address: e.target.value })}
      />
      <Input
        type="number"
        min={2}
        max={data?.limits?.capacityMax ?? 500}
        label={t('events.form.capacity')}
        value={form.capacity}
        onChange={(e) => set({ capacity: Number(e.target.value) })}
      />
      <fieldset className="w-fieldset">
        <legend>{t('events.form.cost')}</legend>
        {[
          ['free', 'events.form.costFree'],
          ['at_venue', 'events.form.costAtVenue'],
          ...(data?.trips ? [['upfront', 'events.form.costUpfront']] : []),
        ].map(([kindValue, key]) => (
          <label key={kindValue} className="w-row">
            <input
              type="radio"
              name="cost"
              checked={form.cost.kind === kindValue}
              onChange={() =>
                set({
                  cost: {
                    kind: /** @type {any} */ (kindValue),
                    amountInr: kindValue === 'free' ? null : (form.cost.amountInr ?? 100),
                  },
                })
              }
            />
            {tx(String(key))}
          </label>
        ))}
        {form.cost.kind !== 'free' ? (
          <Input
            type="number"
            min={1}
            label={t('events.form.amount')}
            value={form.cost.amountInr ?? ''}
            onChange={(e) =>
              set({ cost: { ...form.cost, amountInr: Number(e.target.value) || null } })
            }
          />
        ) : null}
        <p className="w-muted">{data?.paymentNotice}</p>
      </fieldset>
      <label className="w-row">
        <input
          type="checkbox"
          checked={form.alcohol}
          onChange={(e) =>
            set({
              alcohol: e.target.checked,
              minAge: e.target.checked ? (form.minAge ?? 21) : null,
            })
          }
        />
        {t('events.form.alcohol')}
      </label>
      {form.alcohol ? (
        <Input
          type="number"
          min={18}
          max={30}
          label={t('events.form.minAge')}
          value={form.minAge ?? ''}
          onChange={(e) => set({ minAge: Number(e.target.value) || null })}
        />
      ) : null}
      <label className="w-row">
        <input
          type="checkbox"
          checked={form.womenOnly}
          onChange={(e) => set({ womenOnly: e.target.checked })}
        />
        {t('events.form.womenOnly')}
      </label>
      <label className="w-stack">
        {t('events.form.audience')}
        <select
          className="v-input"
          value={form.audience}
          onChange={(e) => set({ audience: /** @type {any} */ (e.target.value) })}
        >
          <option value="my_college">{t('events.form.audienceCollege')}</option>
          <option value="all">{t('events.form.audienceAll')}</option>
        </select>
      </label>
      <fieldset className="w-stack">
        <legend>{t('events.form.cover')}</legend>
        <p className="w-muted">{t('events.form.coverHelp')}</p>
        {shownCover ? (
          <img src={shownCover} alt={t('events.form.coverCurrent')} width={200} />
        ) : null}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          aria-label={t('events.form.coverPick')}
          disabled={cover.isPending}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            setCoverNote('events.form.coverUploading');
            cover.mutate(
              { purpose: 'event_cover', file },
              {
                onSuccess: (uploadId) => {
                  set({ coverUploadId: uploadId });
                  setCoverNote('events.form.coverReady');
                },
                onError: () => setCoverNote('events.form.coverFailed'),
              },
            );
          }}
        />
        {shownCover || form.coverUploadId ? (
          <Button
            variant="secondary"
            type="button"
            onClick={() => {
              set({ coverUploadId: null });
              setCoverNote(null);
            }}
          >
            {t('events.form.coverRemove')}
          </Button>
        ) : null}
        {coverNote ? (
          <p role={coverNote === 'events.form.coverFailed' ? 'alert' : 'status'}>{tx(coverNote)}</p>
        ) : null}
      </fieldset>
      {form.venueType === 'public' ? (
        <label className="w-row">
          <input
            type="checkbox"
            checked={form.autoApprove}
            onChange={(e) => set({ autoApprove: e.target.checked })}
          />
          {t('events.form.autoApprove')}
        </label>
      ) : null}
      {problem ? <p role="alert">{tx(problem)}</p> : null}
      {kind === 'rejected' ? <p role="alert">{t('events.form.rejected')}</p> : null}
      {error && kind !== 'rejected' ? <p role="alert">{t('events.form.error')}</p> : null}
      <div className="w-row">
        <Button variant="secondary" type="button" onClick={() => onDone(null)}>
          {t('events.back')}
        </Button>
        <Button type="submit" loading={busy}>
          {t(event ? 'events.form.save' : 'events.form.submit')}
        </Button>
      </div>
    </form>
  );
}
