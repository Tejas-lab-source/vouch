// @ts-check
import {
  useCancelEvent,
  useDecideRequests,
  useEventAttendees,
  useEventDetail,
  useJoinRequests,
  useMarkAttendance,
  useRemoveAttendee,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button } from '@vouch/ui-web';
import { useState } from 'react';

/**
 * The host's view: requests (approve or decline in bulk), the waitlist, guests (remove, mark who
 * came after the event; no-shows are never public) and cancelling the event.
 * @param {{ eventId: string, onBack: () => void }} props
 */
export function ManageEvent({ eventId, onBack }) {
  const detail = useEventDetail(eventId);
  const requests = useJoinRequests(eventId, 'requested');
  const waitlist = useJoinRequests(eventId, 'waitlisted');
  const attendees = useEventAttendees(eventId);
  const decide = useDecideRequests();
  const mark = useMarkAttendance();
  const remove = useRemoveAttendee();
  const cancel = useCancelEvent();
  const [selected, setSelected] = useState(/** @type {string[]} */ ([]));
  const [summary, setSummary] = useState('');
  const e = detail.data;
  const pending = [...(requests.data?.items ?? []), ...(waitlist.data?.items ?? [])];
  const ended = e ? new Date(e.endsAt) < new Date() : false;

  /** @param {'approve' | 'decline'} decision */
  const run = (decision) =>
    decide.mutate(
      { eventId, userIds: selected, decision },
      {
        onSuccess: (r) => {
          setSelected([]);
          setSummary(
            t('events.manage.decided', {
              approved: r.approved,
              declined: r.declined,
              waitlisted: r.waitlisted,
            }),
          );
        },
      },
    );

  return (
    <div className="w-stack">
      <Button variant="ghost" onClick={onBack}>
        {t('events.back')}
      </Button>
      <h1 className="w-title">{t('events.manage.title')}</h1>
      {e ? <p className="w-muted">{e.title}</p> : null}
      <section className="w-stack">
        <h2 className="w-subtitle">{t('events.manage.requests')}</h2>
        {pending.length === 0 ? <p className="w-muted">{t('events.manage.noRequests')}</p> : null}
        {pending.length > 0 ? (
          <Button
            variant="ghost"
            onClick={() =>
              setSelected(selected.length === pending.length ? [] : pending.map((p) => p.userId))
            }
          >
            {t('events.manage.selectAll')}
          </Button>
        ) : null}
        <ul className="w-list">
          {pending.map((p) => (
            <li key={p.userId} className="w-row">
              <label className="w-row">
                <input
                  type="checkbox"
                  checked={selected.includes(p.userId)}
                  onChange={(ev) =>
                    setSelected(
                      ev.target.checked
                        ? [...selected, p.userId]
                        : selected.filter((u) => u !== p.userId),
                    )
                  }
                />
                {p.card?.name ?? ''}
              </label>
              <span className="w-muted">
                {p.status === 'waitlisted' ? t('events.manage.waitlist') : ''}
              </span>
            </li>
          ))}
        </ul>
        {selected.length > 0 ? (
          <div className="w-row">
            <Button loading={decide.isPending} onClick={() => run('approve')}>
              {t('events.manage.approveSelected')}
            </Button>
            <Button variant="secondary" loading={decide.isPending} onClick={() => run('decline')}>
              {t('events.manage.declineSelected')}
            </Button>
          </div>
        ) : null}
        {summary ? <p role="status">{summary}</p> : null}
      </section>
      <section className="w-stack">
        <h2 className="w-subtitle">{t('events.manage.attendees')}</h2>
        {ended ? <p className="w-muted">{t('events.manage.markHint')}</p> : null}
        <ul className="w-list">
          {(attendees.data?.attendees ?? []).map((/** @type {any} */ a) => (
            <li key={a.userId} className="w-row">
              <span>{a.card?.name ?? ''}</span>
              {ended ? (
                <>
                  <Button
                    variant={a.attended === true ? 'primary' : 'secondary'}
                    onClick={() =>
                      mark.mutate({
                        eventId,
                        body: { marks: [{ userId: a.userId, attended: true }] },
                      })
                    }
                  >
                    {t('events.manage.attended')}
                  </Button>
                  <Button
                    variant={a.attended === false ? 'primary' : 'secondary'}
                    onClick={() =>
                      mark.mutate({
                        eventId,
                        body: { marks: [{ userId: a.userId, attended: false }] },
                      })
                    }
                  >
                    {t('events.manage.noShow')}
                  </Button>
                </>
              ) : (
                <Button
                  variant="ghost"
                  onClick={() => remove.mutate({ eventId, userId: a.userId })}
                >
                  {t('events.manage.remove')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      </section>
      {e && !ended && e.status !== 'cancelled' ? (
        <Button
          variant="secondary"
          loading={cancel.isPending}
          onClick={() => {
            if (window.confirm(t('events.manage.cancelConfirm')))
              cancel.mutate(eventId, { onSuccess: onBack });
          }}
        >
          {t('events.manage.cancelEvent')}
        </Button>
      ) : null}
    </div>
  );
}
