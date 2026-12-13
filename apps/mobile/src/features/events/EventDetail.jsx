// @ts-check
import {
  useClub,
  codeKey,
  costText,
  eventErrorKind,
  joinAction,
  sharePlanText,
  useCancelJoin,
  useEventAddress,
  useEventAttendees,
  useEventDetail,
  useRateHost,
  useRequestJoin,
  useSetHideMe,
} from '@vouch/features-core';
import { t, tx } from '@vouch/i18n';
import { Button, Chip, Input, Sheet, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { Image, Share, View } from 'react-native';
import { Choice } from '../../shared/ui/Choice.jsx';
import { ReportSheet } from './ReportSheet.jsx';

/**
 * Phase 26 (stage E): a club's event names the club as its host, never the member who made it.
 * @param {{ clubId?: string }} props
 */
function ClubHost({ clubId }) {
  const club = useClub(clubId ?? '');
  const name = /** @type {any} */ (club.data)?.name;
  return (
    <Text>{`${name ? `${t('events.detail.host', { name })} · ` : ''}${t('events.detail.clubHost')}`}</Text>
  );
}

/** @param {{ eventId: string }} props The private address: only on request, only in its window. */
function AddressBlock({ eventId }) {
  const { space } = useTheme();
  const [shown, setShown] = useState(false);
  const address = useEventAddress(eventId, { enabled: shown });
  const kind = address.error ? eventErrorKind(address.error) : null;
  return (
    <View style={{ gap: space[2] }}>
      <Text variant="h2">{t('events.address.title')}</Text>
      {address.data ? (
        <>
          <Text selectable>{address.data.address}</Text>
          <Text muted>
            {t('events.address.until', {
              time: new Date(address.data.availableUntil).toLocaleString(),
            })}
          </Text>
          <Button
            variant="secondary"
            title={t('events.address.hide')}
            onPress={() => setShown(false)}
          />
        </>
      ) : (
        <Button
          variant="secondary"
          title={t('events.address.show')}
          loading={address.isFetching}
          onPress={() => setShown(true)}
        />
      )}
      {kind === 'notAvailable' ? <Text>{t('events.address.gone')}</Text> : null}
      {kind === 'restricted' ? (
        <Text accessibilityRole="alert">{t('events.address.forbidden')}</Text>
      ) : null}
    </View>
  );
}

/** @param {{ eventId: string, onDone: () => void }} props */
function RateSheet({ eventId, onDone }) {
  const { space } = useTheme();
  const rate = useRateHost();
  const [stars, setStars] = useState(5);
  const [tags, setTags] = useState(/** @type {any[]} */ ([]));
  const [note, setNote] = useState('');
  /** @param {string} tag */
  const toggle = (tag) =>
    setTags((c) => (c.includes(tag) ? c.filter((x) => x !== tag) : [...c, tag].slice(0, 3)));
  return (
    <Sheet open title={t('events.rate.title')} onClose={onDone}>
      <View style={{ gap: space[2] }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {[1, 2, 3, 4, 5].map((n) => (
            <Choice
              key={n}
              label={t('events.rate.stars', { n })}
              selected={stars === n}
              onPress={() => setStars(n)}
            />
          ))}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {['well_organised', 'felt_safe', 'felt_unsafe'].map((tag) => (
            <Choice
              key={tag}
              kind="checkbox"
              label={tx(`events.rate.tag.${codeKey(tag)}`)}
              selected={tags.includes(tag)}
              onPress={() => toggle(tag)}
            />
          ))}
        </View>
        {tags.includes('felt_unsafe') ? <Text>{t('events.rate.unsafeNote')}</Text> : null}
        <Input
          label={t('events.rate.note')}
          value={note}
          onChangeText={setNote}
          maxLength={300}
          multiline
        />
        {rate.isSuccess ? <Text accessibilityRole="alert">{t('events.rate.thanks')}</Text> : null}
        {rate.isError ? <Text accessibilityRole="alert">{t('events.error')}</Text> : null}
        <Button
          title={t('events.rate.submit')}
          loading={rate.isPending}
          disabled={rate.isSuccess}
          onPress={() => rate.mutate({ eventId, stars, tags, note: note.trim() || undefined })}
        />
        <Button variant="secondary" title={t('events.back')} onPress={onDone} />
      </View>
    </Sheet>
  );
}

/**
 * One event: what, when, area and city, host, cost (display only), join or cancel, the address for
 * approved guests, safety (share my plan, emergency numbers, report) and rating after.
 * @param {{ eventId: string, onBack: () => void, onManage: (id: string) => void, onEdit: (event: any) => void }} props
 */
export function EventDetail({ eventId, onBack, onManage, onEdit }) {
  const { space } = useTheme();
  const detail = useEventDetail(eventId);
  const join = useRequestJoin();
  const cancel = useCancelJoin();
  const hide = useSetHideMe();
  const attendees = useEventAttendees(eventId);
  const [tips, setTips] = useState(false);
  const [tipsOk, setTipsOk] = useState(false);
  const [hideMe, setHideMe] = useState(false);
  const [report, setReport] = useState(/** @type {null | 'event' | 'host'} */ (null));
  const [rating, setRating] = useState(false);
  const [notice, setNotice] = useState('');
  const e = detail.data;
  if (detail.isLoading) return <Text>{t('events.loading')}</Text>;
  if (!e) {
    return (
      <View style={{ gap: space[2] }}>
        <Text accessibilityRole="alert">{t('events.detail.notFound')}</Text>
        <Button variant="secondary" title={t('events.back')} onPress={onBack} />
      </View>
    );
  }
  const action = joinAction(e);
  const [costKey, costValues] = costText(e.cost);
  const privateVenue = e.venueType === 'private';
  const canSeeAddress = privateVenue && (e.mine || e.join === 'approved');
  const send = () =>
    join.mutate(
      { eventId, acceptedSafetyTips: e.safetyTips ? true : undefined, hideMe },
      {
        onSuccess: () => {
          setTips(false);
          setNotice(t('events.join.sent'));
        },
      },
    );
  return (
    <View style={{ gap: space[3] }}>
      <Button variant="ghost" title={t('events.back')} onPress={onBack} />
      {e.coverUrl ? (
        <Image
          source={{ uri: e.coverUrl }}
          accessibilityIgnoresInvertColors
          accessibilityLabel={t('events.card.cover')}
          style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: 12 }}
        />
      ) : null}
      <Text variant="h1">{`${e.emoji} ${e.title}`}</Text>
      <Text>
        {t('events.detail.when', {
          start: new Date(e.startsAt).toLocaleString(),
          end: new Date(e.endsAt).toLocaleString(),
        })}
      </Text>
      <Text>
        {privateVenue && !e.address
          ? t('events.card.where', { area: e.area, city: e.city })
          : `${e.address}, ${e.city}`}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[1] }}>
        <Chip>{tx(costKey, costValues)}</Chip>
        <Chip>{t('events.card.going', { count: e.goingCount })}</Chip>
        <Chip>{t('events.card.spots', { count: e.goingCount, capacity: e.capacity })}</Chip>
        {e.womenOnly ? <Chip>{t('events.card.women')}</Chip> : null}
        {e.alcohol ? <Chip>{t('events.card.alcohol', { age: e.minAge ?? 18 })}</Chip> : null}
      </View>
      {e.paymentNotice ? <Text accessibilityRole="summary">{e.paymentNotice}</Text> : null}
      {e.reviewNote ? <Text>{`${t('events.detail.reviewNote')}: ${e.reviewNote}`}</Text> : null}
      <Text variant="h2">{t('events.detail.about')}</Text>
      <Text>{e.description}</Text>
      <Text variant="h2">{t('events.detail.rules')}</Text>
      <Text>{e.rules}</Text>
      {e.host ? (
        <>
          <Text>{`${t('events.detail.host', { name: e.host.name })} · ${tx(`events.host.badge.${codeKey(e.host.badge)}`)}`}</Text>
          <Text muted>
            {e.host.ratingAverage
              ? t('events.detail.rating', {
                  rating: e.host.ratingAverage.toFixed(1),
                  count: e.host.eventsHosted,
                })
              : t('events.detail.noRating', { count: e.host.eventsHosted })}
          </Text>
        </>
      ) : (
        <ClubHost clubId={e.clubId} />
      )}
      {privateVenue && !canSeeAddress ? (
        <Text muted>{t('events.detail.privateNote', { hours: 3 })}</Text>
      ) : null}
      {canSeeAddress ? <AddressBlock eventId={eventId} /> : null}

      {action === 'manage' ? (
        <View style={{ gap: space[2] }}>
          <Button title={t('events.manage.title')} onPress={() => onManage(eventId)} />
          <Button variant="secondary" title={t('events.manage.edit')} onPress={() => onEdit(e)} />
        </View>
      ) : action === 'request' || action === 'waitlist' ? (
        <View style={{ gap: space[2] }}>
          <Choice
            kind="checkbox"
            wide
            label={t('events.join.hideMe')}
            selected={hideMe}
            onPress={() => setHideMe(!hideMe)}
          />
          <Button
            title={t(action === 'waitlist' ? 'events.join.waitlist' : 'events.join.request')}
            loading={join.isPending}
            onPress={() => (e.safetyTips ? setTips(true) : send())}
          />
        </View>
      ) : (
        <View style={{ gap: space[2] }}>
          <Text accessibilityRole="alert">{tx(`events.join.${action}`)}</Text>
          {action === 'going' ? (
            <Choice
              kind="checkbox"
              wide
              label={t('events.join.hideMe')}
              selected={false}
              onPress={() => hide.mutate({ eventId, hideMe: true })}
            />
          ) : null}
          {action === 'requested' || action === 'waitlisted' || action === 'going' ? (
            <Button
              variant="secondary"
              title={t(action === 'going' ? 'events.join.cancelGoing' : 'events.join.cancel')}
              loading={cancel.isPending}
              onPress={() => cancel.mutate(eventId)}
            />
          ) : null}
        </View>
      )}
      {join.isError ? (
        <Text accessibilityRole="alert">
          {eventErrorKind(join.error) === 'restricted'
            ? t('events.join.restricted')
            : t('events.join.error')}
        </Text>
      ) : null}
      {notice ? <Text accessibilityRole="alert">{notice}</Text> : null}

      {attendees.data && attendees.data.attendees.length > 0 ? (
        <View style={{ gap: space[1] }}>
          <Text variant="h2">{t('events.guests.title')}</Text>
          {attendees.data.attendees.map((/** @type {any} */ a) => (
            <Text key={a.userId}>{a.card?.name ?? ''}</Text>
          ))}
        </View>
      ) : null}

      <View style={{ gap: space[2] }}>
        <Text variant="h2">{t('events.safety.title')}</Text>
        <Button
          variant="secondary"
          title={t('events.safety.share')}
          onPress={() => void Share.share({ message: sharePlanText(e, t) })}
        />
        {!e.mine ? (
          <>
            <Button
              variant="ghost"
              title={t('events.safety.report')}
              onPress={() => setReport('event')}
            />
            {e.host ? (
              <Button
                variant="ghost"
                title={t('events.safety.reportHost')}
                onPress={() => setReport('host')}
              />
            ) : null}
          </>
        ) : null}
        <Text muted>
          {`${t('events.safety.emergency')}: ${e.emergency.map((/** @type {any} */ x) => `${x.label} ${x.number}`).join(' · ')}`}
        </Text>
      </View>
      {e.canRate && !e.rated ? (
        <Button title={t('events.rate.cta')} onPress={() => setRating(true)} />
      ) : null}
      {rating ? <RateSheet eventId={eventId} onDone={() => setRating(false)} /> : null}
      {report ? (
        <ReportSheet
          eventId={eventId}
          hostId={e.host?.userId}
          target={report}
          onClose={() => setReport(null)}
        />
      ) : null}
      <Sheet open={tips} title={t('events.tips.title')} onClose={() => setTips(false)}>
        <View style={{ gap: space[2] }}>
          <Text>{t('events.tips.intro')}</Text>
          {['one', 'two', 'three', 'four'].map((k) => (
            <Text key={k}>{`• ${tx(`events.tips.${k}`)}`}</Text>
          ))}
          <Choice
            kind="checkbox"
            wide
            label={t('events.tips.accept')}
            selected={tipsOk}
            onPress={() => setTipsOk(!tipsOk)}
          />
          <Button
            title={t('events.tips.continue')}
            disabled={!tipsOk}
            loading={join.isPending}
            onPress={send}
          />
        </View>
      </Sheet>
    </View>
  );
}
