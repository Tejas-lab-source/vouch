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
import { Button, Input, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { Image, View } from 'react-native';
import { Choice } from '../../shared/ui/Choice.jsx';
import { pickImage } from './pick-image.js';

/**
 * Create or edit an event. A private venue's address is sent once, stored encrypted, and never
 * read back here (an edit asks for it again). Dates are typed as `YYYY-MM-DD HH:MM` (local).
 * Phase 26 (stage E): with `clubId`, a new event is the club's (its page names the club).
 * @param {{ event?: any, clubId?: string, onDone: (result: { status: string } | null) => void }} props
 */
export function EventForm({ event, clubId, onDone }) {
  const { space } = useTheme();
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
  const chooseCover = async () => {
    const file = await pickImage();
    if (!file) return;
    setCoverNote('events.form.coverUploading');
    try {
      const uploadId = await cover.mutateAsync({ purpose: 'event_cover', file });
      set({ coverUploadId: uploadId });
      setCoverNote('events.form.coverReady');
    } catch {
      setCoverNote('events.form.coverFailed');
    }
  };
  const data = config.data;
  const categories = (data?.categories ?? []).filter((/** @type {any} */ c) => c.available);
  const error = create.error ?? update.error;
  const kind = error ? eventErrorKind(error) : null;
  /** @param {Partial<typeof form>} patch */
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  /** @param {string} iso */
  const local = (iso) => {
    const d = new Date(iso);
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16).replace('T', ' ');
  };
  /** @param {string} text @param {'startsAt' | 'endsAt'} field */
  const parse = (text, field) => {
    const d = new Date(text.replace(' ', 'T'));
    if (!Number.isNaN(d.getTime())) set({ [field]: d.toISOString() });
  };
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
    <View style={{ gap: space[3] }}>
      <Text variant="h1">{t(event ? 'events.form.edit' : 'events.form.title')}</Text>
      <Text muted>{t('events.form.noContacts')}</Text>
      <Input
        label={t('events.form.name')}
        value={form.title}
        maxLength={80}
        onChangeText={(v) => set({ title: v })}
      />
      <Text variant="label">{t('events.form.category')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {categories.map((/** @type {any} */ c) => (
          <Choice
            key={c.key}
            label={`${c.emoji} ${c.label}`}
            selected={form.category === c.key}
            onPress={() => set({ category: c.key })}
          />
        ))}
      </View>
      <Input
        label={t('events.form.description')}
        value={form.description}
        maxLength={1500}
        multiline
        onChangeText={(v) => set({ description: v })}
      />
      <Input
        label={t('events.form.rules')}
        value={form.rules}
        maxLength={600}
        multiline
        onChangeText={(v) => set({ rules: v })}
      />
      <Input
        label={t('events.form.starts')}
        hint="YYYY-MM-DD HH:MM"
        defaultValue={local(form.startsAt)}
        onEndEditing={(e) => parse(e.nativeEvent.text, 'startsAt')}
      />
      <Input
        label={t('events.form.ends')}
        hint="YYYY-MM-DD HH:MM"
        defaultValue={local(form.endsAt)}
        onEndEditing={(e) => parse(e.nativeEvent.text, 'endsAt')}
      />
      <Text variant="label">{t('events.form.venue')}</Text>
      <View>
        <Choice
          wide
          label={t('events.form.venuePublic')}
          selected={form.venueType === 'public'}
          onPress={() => set({ venueType: 'public' })}
        />
        {data?.privateVenues ? (
          <Choice
            wide
            label={t('events.form.venuePrivate')}
            selected={form.venueType === 'private'}
            onPress={() => set({ venueType: 'private', autoApprove: false })}
          />
        ) : null}
      </View>
      <Text variant="label">{t('events.form.locality')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {(data?.localities ?? []).slice(0, 60).map((/** @type {any} */ l) => (
          <Choice
            key={l.id}
            label={`${l.name}, ${l.city}`}
            selected={form.localityId === l.id}
            onPress={() => set({ localityId: l.id })}
          />
        ))}
      </View>
      <Input
        label={t('events.form.address')}
        hint={form.venueType === 'private' ? t('events.form.addressHint') : undefined}
        value={form.address}
        maxLength={300}
        autoComplete="off"
        autoCorrect={false}
        onChangeText={(v) => set({ address: v })}
      />
      <Input
        label={t('events.form.capacity')}
        keyboardType="number-pad"
        value={String(form.capacity)}
        onChangeText={(v) => set({ capacity: Number(v) || 0 })}
      />
      <Text variant="label">{t('events.form.cost')}</Text>
      <View>
        {[
          ['free', 'events.form.costFree'],
          ['at_venue', 'events.form.costAtVenue'],
          ...(data?.trips ? [['upfront', 'events.form.costUpfront']] : []),
        ].map(([k, key]) => (
          <Choice
            key={k}
            wide
            label={tx(String(key))}
            selected={form.cost.kind === k}
            onPress={() =>
              set({
                cost: {
                  kind: /** @type {any} */ (k),
                  amountInr: k === 'free' ? null : (form.cost.amountInr ?? 100),
                },
              })
            }
          />
        ))}
      </View>
      {form.cost.kind !== 'free' ? (
        <Input
          label={t('events.form.amount')}
          keyboardType="number-pad"
          value={String(form.cost.amountInr ?? '')}
          onChangeText={(v) => set({ cost: { ...form.cost, amountInr: Number(v) || null } })}
        />
      ) : null}
      <Text muted>{data?.paymentNotice}</Text>
      <Choice
        kind="checkbox"
        wide
        label={t('events.form.alcohol')}
        selected={form.alcohol}
        onPress={() =>
          set({ alcohol: !form.alcohol, minAge: form.alcohol ? null : (form.minAge ?? 21) })
        }
      />
      {form.alcohol ? (
        <Input
          label={t('events.form.minAge')}
          keyboardType="number-pad"
          value={String(form.minAge ?? '')}
          onChangeText={(v) => set({ minAge: Number(v) || null })}
        />
      ) : null}
      <Choice
        kind="checkbox"
        wide
        label={t('events.form.womenOnly')}
        selected={form.womenOnly}
        onPress={() => set({ womenOnly: !form.womenOnly })}
      />
      <Text variant="label">{t('events.form.audience')}</Text>
      <View>
        <Choice
          wide
          label={t('events.form.audienceCollege')}
          selected={form.audience === 'my_college'}
          onPress={() => set({ audience: 'my_college' })}
        />
        <Choice
          wide
          label={t('events.form.audienceAll')}
          selected={form.audience === 'all'}
          onPress={() => set({ audience: 'all' })}
        />
      </View>
      <Text variant="label">{t('events.form.cover')}</Text>
      <Text>{t('events.form.coverHelp')}</Text>
      {shownCover ? (
        <Image
          source={{ uri: shownCover }}
          accessibilityLabel={t('events.form.coverCurrent')}
          style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: 12 }}
        />
      ) : null}
      <Button
        variant="secondary"
        title={t('events.form.coverPick')}
        loading={cover.isPending}
        onPress={() => void chooseCover()}
      />
      {shownCover || form.coverUploadId ? (
        <Button
          variant="secondary"
          title={t('events.form.coverRemove')}
          onPress={() => {
            set({ coverUploadId: null });
            setCoverNote(null);
          }}
        />
      ) : null}
      {coverNote ? (
        <Text accessibilityRole={coverNote === 'events.form.coverFailed' ? 'alert' : undefined}>
          {tx(coverNote)}
        </Text>
      ) : null}
      {form.venueType === 'public' ? (
        <Choice
          kind="checkbox"
          wide
          label={t('events.form.autoApprove')}
          selected={form.autoApprove}
          onPress={() => set({ autoApprove: !form.autoApprove })}
        />
      ) : null}
      {problem ? <Text accessibilityRole="alert">{tx(problem)}</Text> : null}
      {kind === 'rejected' ? (
        <Text accessibilityRole="alert">{t('events.form.rejected')}</Text>
      ) : null}
      {error && kind !== 'rejected' ? (
        <Text accessibilityRole="alert">{t('events.form.error')}</Text>
      ) : null}
      <Button
        title={t(event ? 'events.form.save' : 'events.form.submit')}
        loading={create.isPending || update.isPending || cover.isPending}
        onPress={submit}
      />
      <Button variant="secondary" title={t('events.back')} onPress={() => onDone(null)} />
    </View>
  );
}
