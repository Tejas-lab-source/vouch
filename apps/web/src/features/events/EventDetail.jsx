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
import { Button, Chip, Modal } from '@vouch/ui-web';
import { useState } from 'react';
import { ReportDialog } from './ReportDialog.jsx';

/**
 * Phase 26 (stage E): a club's event names the club as its host, never the member who made it.
 * @param {{ clubId?: string }} props
 */
function ClubHost({ clubId }) {
  const club = useClub(clubId ?? '');
  const name = /** @type {any} */ (club.data)?.name;
  return (
    <p>
      {name ? t('events.detail.host', { name }) : null} <Chip>{t('events.detail.clubHost')}</Chip>
    </p>
  );
}

/** @param {{ eventId: string }} props The private address, only on request and only in its window. */
function AddressBlock({ eventId }) {
  const [shown, setShown] = useState(false);
  const address = useEventAddress(eventId, { enabled: shown });
  const kind = address.error ? eventErrorKind(address.error) : null;
  return (
    <section className="w-stack" aria-label={t('events.address.title')}>
      <h2 className="w-subtitle">{t('events.address.title')}</h2>
      {address.data ? (
        <>
          <p>{address.data.address}</p>
          <p className="w-muted">
            {t('events.address.until', {
              time: new Date(address.data.availableUntil).toLocaleString(),
            })}
          </p>
          <Button variant="secondary" onClick={() => setShown(false)}>
            {t('events.address.hide')}
          </Button>
        </>
      ) : (
        <Button variant="secondary" loading={address.isFetching} onClick={() => setShown(true)}>
          {t('events.address.show')}
        </Button>
      )}
      {kind === 'notAvailable' ? <p role="status">{t('events.address.gone')}</p> : null}
      {kind === 'restricted' ? <p role="alert">{t('events.address.forbidden')}</p> : null}
    </section>
  );
}

/** @param {{ eventId: string, onDone: () => void }} props */
function RateDialog({ eventId, onDone }) {
  const rate = useRateHost();
  const [stars, setStars] = useState(5);
  const [tags, setTags] = useState(/** @type {any[]} */ ([]));
  const [note, setNote] = useState('');
  const toggle = (/** @type {string} */ tag) =>
    setTags((c) => (c.includes(tag) ? c.filter((x) => x !== tag) : [...c, tag].slice(0, 3)));
  return (
    <Modal open title={t('events.rate.title')} onClose={onDone}>
      <div className="w-stack">
        <div className="w-row" role="radiogroup" aria-label={t('events.rate.title')}>
          {[1, 2, 3, 4, 5].map((n) => (
            <Button
              key={n}
              variant={stars === n ? 'primary' : 'secondary'}
              role="radio"
              aria-checked={stars === n}
              aria-label={t('events.rate.stars', { n })}
              onClick={() => setStars(n)}
            >
              {n}
            </Button>
          ))}
        </div>
        <div className="w-row">
          {['well_organised', 'felt_safe', 'felt_unsafe'].map((tag) => (
            <Button
              key={tag}
              variant={tags.includes(tag) ? 'primary' : 'secondary'}
              aria-pressed={tags.includes(tag)}
              onClick={() => toggle(tag)}
            >
              {tx(`events.rate.tag.${codeKey(tag)}`)}
            </Button>
          ))}
        </div>
        {tags.includes('felt_unsafe') ? <p role="note">{t('events.rate.unsafeNote')}</p> : null}
        <label className="w-stack">
          {t('events.rate.note')}
          <textarea
            className="v-input"
            maxLength={300}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        {rate.isSuccess ? <p role="status">{t('events.rate.thanks')}</p> : null}
        {rate.isError ? <p role="alert">{t('events.error')}</p> : null}
        <div className="w-row">
          <Button variant="secondary" onClick={onDone}>
            {t('events.back')}
          </Button>
          <Button
            loading={rate.isPending}
            disabled={rate.isSuccess}
            onClick={() => rate.mutate({ eventId, stars, tags, note: note.trim() || undefined })}
          >
            {t('events.rate.submit')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * One event: what, when, area and city, host, cost (display only), join/cancel, the address for
 * approved guests, safety (share my plan, emergency numbers, report) and rating after.
 * @param {{ eventId: string, onBack: () => void, onManage: (id: string) => void, onEdit: (event: any) => void }} props
 */
export function EventDetail({ eventId, onBack, onManage, onEdit }) {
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
  if (detail.isLoading) return <p>{t('events.loading')}</p>;
  if (!e) {
    return (
      <div className="w-stack">
        <p role="alert">{t('events.detail.notFound')}</p>
        <Button variant="secondary" onClick={onBack}>
          {t('events.back')}
        </Button>
      </div>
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
  const sharePlan = async () => {
    const text = sharePlanText(e, t);
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        setNotice(t('events.safety.copied'));
      }
    } catch {
      /* the person closed the share sheet */
    }
  };

  return (
    <article className="w-stack">
      <Button variant="ghost" onClick={onBack}>
        {t('events.back')}
      </Button>
      {e.coverUrl ? (
        <img src={e.coverUrl} alt="" className="w-event-cover" width={1080} height={608} />
      ) : null}
      <h1 className="w-title">
        <span aria-hidden="true">{e.emoji} </span>
        {e.title}
      </h1>
      <p>
        {t('events.detail.when', {
          start: new Date(e.startsAt).toLocaleString(),
          end: new Date(e.endsAt).toLocaleString(),
        })}
      </p>
      <p>
        {privateVenue && !e.address
          ? t('events.card.where', { area: e.area, city: e.city })
          : `${e.address}, ${e.city}`}
      </p>
      <div className="w-row">
        <Chip>{tx(costKey, costValues)}</Chip>
        <Chip>{t('events.card.going', { count: e.goingCount })}</Chip>
        <Chip>{t('events.card.spots', { count: e.goingCount, capacity: e.capacity })}</Chip>
        {e.womenOnly ? <Chip>{t('events.card.women')}</Chip> : null}
        {e.alcohol ? <Chip>{t('events.card.alcohol', { age: e.minAge ?? 18 })}</Chip> : null}
      </div>
      {e.paymentNotice ? <p role="note">{e.paymentNotice}</p> : null}
      {e.reviewNote ? (
        <p role="note">
          {t('events.detail.reviewNote')}: {e.reviewNote}
        </p>
      ) : null}
      <section className="w-stack">
        <h2 className="w-subtitle">{t('events.detail.about')}</h2>
        <p>{e.description}</p>
        <h2 className="w-subtitle">{t('events.detail.rules')}</h2>
        <p>{e.rules}</p>
      </section>
      {e.host ? (
        <p>
          {t('events.detail.host', { name: e.host.name })} ·{' '}
          <Chip>{tx(`events.host.badge.${codeKey(e.host.badge)}`)}</Chip>
          <br />
          <span className="w-muted">
            {e.host.ratingAverage
              ? t('events.detail.rating', {
                  rating: e.host.ratingAverage.toFixed(1),
                  count: e.host.eventsHosted,
                })
              : t('events.detail.noRating', { count: e.host.eventsHosted })}
          </span>
        </p>
      ) : (
        <ClubHost clubId={e.clubId} />
      )}
      {privateVenue && !canSeeAddress ? (
        <p className="w-muted">{t('events.detail.privateNote', { hours: 3 })}</p>
      ) : null}
      {canSeeAddress ? <AddressBlock eventId={eventId} /> : null}

      {action === 'manage' ? (
        <div className="w-row">
          <Button onClick={() => onManage(eventId)}>{t('events.manage.title')}</Button>
          <Button variant="secondary" onClick={() => onEdit(e)}>
            {t('events.manage.edit')}
          </Button>
        </div>
      ) : action === 'request' || action === 'waitlist' ? (
        <>
          <label className="w-row">
            <input
              type="checkbox"
              checked={hideMe}
              onChange={(ev) => setHideMe(ev.target.checked)}
            />
            {t('events.join.hideMe')}
          </label>
          <Button loading={join.isPending} onClick={() => (e.safetyTips ? setTips(true) : send())}>
            {t(action === 'waitlist' ? 'events.join.waitlist' : 'events.join.request')}
          </Button>
        </>
      ) : (
        <div className="w-stack">
          <p role="status">{tx(`events.join.${action}`)}</p>
          {action === 'going' ? (
            <label className="w-row">
              <input
                type="checkbox"
                disabled={hide.isPending}
                onChange={(ev) => hide.mutate({ eventId, hideMe: ev.target.checked })}
              />
              {t('events.join.hideMe')}
            </label>
          ) : null}
          {action === 'requested' || action === 'waitlisted' || action === 'going' ? (
            <Button
              variant="secondary"
              loading={cancel.isPending}
              onClick={() => cancel.mutate(eventId)}
            >
              {t(action === 'going' ? 'events.join.cancelGoing' : 'events.join.cancel')}
            </Button>
          ) : null}
        </div>
      )}
      {join.isError ? (
        <p role="alert">
          {eventErrorKind(join.error) === 'restricted'
            ? t('events.join.restricted')
            : t('events.join.error')}
        </p>
      ) : null}
      {notice ? <p role="status">{notice}</p> : null}

      {attendees.data && attendees.data.attendees.length > 0 ? (
        <section className="w-stack">
          <h2 className="w-subtitle">{t('events.guests.title')}</h2>
          <ul className="w-list">
            {attendees.data.attendees.map((/** @type {any} */ a) => (
              <li key={a.userId}>{a.card?.name ?? ''}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="w-stack" aria-label={t('events.safety.title')}>
        <h2 className="w-subtitle">{t('events.safety.title')}</h2>
        <div className="w-row">
          <Button variant="secondary" onClick={sharePlan}>
            {t('events.safety.share')}
          </Button>
          {!e.mine ? (
            <Button variant="ghost" onClick={() => setReport('event')}>
              {t('events.safety.report')}
            </Button>
          ) : null}
          {!e.mine && e.host ? (
            <Button variant="ghost" onClick={() => setReport('host')}>
              {t('events.safety.reportHost')}
            </Button>
          ) : null}
        </div>
        <p className="w-muted">
          {t('events.safety.emergency')}:{' '}
          {e.emergency.map((/** @type {any} */ x) => `${x.label} ${x.number}`).join(' · ')}
        </p>
      </section>
      {e.canRate && !e.rated ? (
        <Button onClick={() => setRating(true)}>{t('events.rate.cta')}</Button>
      ) : null}
      {rating ? <RateDialog eventId={eventId} onDone={() => setRating(false)} /> : null}
      {report ? (
        <ReportDialog
          eventId={eventId}
          hostId={e.host?.userId}
          target={report}
          onClose={() => setReport(null)}
        />
      ) : null}
      <Modal open={tips} title={t('events.tips.title')} onClose={() => setTips(false)}>
        <div className="w-stack">
          <p>{t('events.tips.intro')}</p>
          <ul>
            {['one', 'two', 'three', 'four'].map((k) => (
              <li key={k}>{tx(`events.tips.${k}`)}</li>
            ))}
          </ul>
          <label className="w-row">
            <input
              type="checkbox"
              checked={tipsOk}
              onChange={(ev) => setTipsOk(ev.target.checked)}
            />
            {t('events.tips.accept')}
          </label>
          <Button disabled={!tipsOk} loading={join.isPending} onClick={send}>
            {t('events.tips.continue')}
          </Button>
        </div>
      </Modal>
    </article>
  );
}
