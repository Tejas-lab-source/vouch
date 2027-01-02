// @ts-check
import {
  clockTime,
  MEET_STATUS_KEY,
  MEET_TIME_KEY,
  MEET_TIMES,
  meetStage,
  nextMeetStatus,
  parseGameCard,
  useMeet,
  useMeetActions,
  useMeetEnabled,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Icon, icons, Modal, StatusBadge, Toast } from '@vouch/ui-web';
import { useState } from 'react';

/** @typedef {import('@vouch/i18n').MessageKey} MessageKey */

/**
 * Phase 34 — Meet here (flag `meet_here.v1`), inside the chat of two matched people on the same
 * campus. A place from a short staff-made list of busy public places, a time (now, in 10 or in 20
 * minutes), and each person's own status. No location is asked for or shown: "Here" is only what
 * the person taps. Shown only when the server says the chat may use it (same campus, 2+ places).
 * @param {{ conversationId: string, user?: { name: string } | null }} props
 */
export function MeetBar({ conversationId, user }) {
  const enabled = useMeetEnabled();
  const meet = useMeet(conversationId, { enabled });
  const actions = useMeetActions(conversationId);
  const [picking, setPicking] = useState(false);
  const data = /** @type {any} */ (meet.data);
  if (!enabled || !data) return null;
  const plan = data.plan;
  const stage = meetStage(plan);
  const name = user?.name ?? '';
  const failed = [actions.ask, actions.answer, actions.status, actions.cancel].some(
    (m) => m.isError,
  );
  const open = stage === 'none' || stage === 'closed';
  if (!data.available && open) return null;
  return (
    <section className="w-meet" aria-label={t('meet.open')} data-testid="meet-bar">
      {failed ? <Toast tone="error" message={t('meet.error')} /> : null}
      {open ? (
        <Button variant="ghost" onClick={() => setPicking(true)} data-testid="meet-open">
          <Icon icon={icons.area} size={20} />
          {t('meet.open')}
        </Button>
      ) : null}
      {stage === 'waiting' ? (
        <p className="w-meet__line" role="status">
          {t('meet.card.ask', { place: plan.place.name })} · {clockTime(plan.meetAt)} ·{' '}
          {t('meet.card.waiting', { name })}
        </p>
      ) : null}
      {stage === 'asked_me' ? (
        <div className="w-meet__ask" data-testid="meet-ask">
          <p className="w-meet__title">{t('meet.card.ask', { place: plan.place.name })}</p>
          <p className="w-muted">{t('meet.card.at', { time: clockTime(plan.meetAt) })}</p>
          <div className="w-row">
            <Button
              loading={actions.answer.isPending}
              onClick={() => actions.answer.mutate({ planId: plan.id, answer: 'ok' })}
              data-testid="meet-ok"
            >
              {t('meet.card.ok')}
            </Button>
            <Button variant="secondary" onClick={() => setPicking(true)} data-testid="meet-other">
              {t('meet.card.other')}
            </Button>
            <Button
              variant="ghost"
              onClick={() => actions.answer.mutate({ planId: plan.id, answer: 'not_today' })}
              data-testid="meet-not-today"
            >
              {t('meet.card.notToday')}
            </Button>
          </div>
          <p className="w-free__note">{t('meet.card.note', { name })}</p>
        </div>
      ) : null}
      {stage === 'accepted' || stage === 'both_here' ? (
        <MeetPlanView plan={plan} name={name} actions={actions} stage={stage} />
      ) : null}
      {picking ? (
        <MeetPicker
          data={data}
          name={name}
          busy={actions.ask.isPending}
          onClose={() => setPicking(false)}
          onAsk={(body) =>
            actions.ask.mutate(body, {
              onSuccess: () => setPicking(false),
            })
          }
        />
      ) : null}
    </section>
  );
}

/**
 * @param {{ plan: any, name: string, stage: string, actions: ReturnType<typeof useMeetActions> }} props
 */
function MeetPlanView({ plan, name, stage, actions }) {
  const next = nextMeetStatus(plan.myStatus);
  return (
    <div className="w-meet__plan" data-testid="meet-plan">
      <p className="w-meet__title">{t('meet.plan.title', { place: plan.place.name })}</p>
      <p className="w-muted">
        {t('meet.card.at', { time: clockTime(plan.meetAt) })}
        {plan.place.spot ? ` · ${t('meet.plan.spot', { spot: plan.place.spot })}` : ''}
      </p>
      {stage === 'both_here' ? (
        <StatusBadge status="verified">{t('meet.plan.bothHere')}</StatusBadge>
      ) : null}
      <dl className="w-meet__statuses">
        <div>
          <dt>{t('meet.plan.you')}</dt>
          <dd data-testid="meet-my-status">{t(statusKey(plan.myStatus))}</dd>
        </div>
        <div>
          <dt>{name}</dt>
          <dd data-testid="meet-their-status">{t(statusKey(plan.theirStatus))}</dd>
        </div>
      </dl>
      <div className="w-row">
        {next ? (
          <Button
            loading={actions.status.isPending}
            onClick={() => actions.status.mutate({ planId: plan.id, status: next })}
            data-testid="meet-status-next"
          >
            {t(next === 'on_the_way' ? 'meet.action.onMyWay' : 'meet.action.here')}
          </Button>
        ) : null}
        <Button
          variant="secondary"
          onClick={() =>
            /** @type {HTMLElement | null} */ (
              document.querySelector('.w-composer__input')
            )?.focus()
          }
        >
          {t('meet.action.message')}
        </Button>
        <Button
          variant="ghost"
          onClick={() => actions.cancel.mutate(plan.id)}
          data-testid="meet-cancel"
        >
          {t('meet.action.cantMake')}
        </Button>
      </div>
    </div>
  );
}

/** @param {string} status @returns {MessageKey} */
const statusKey = (status) =>
  /** @type {MessageKey} */ (
    new Map(Object.entries(MEET_STATUS_KEY)).get(status) ?? 'meet.status.notLeft'
  );

/**
 * The picker: a small campus map with pins (only when the repo has a map image for the campus),
 * the list of places, the time, and "Ask {name}".
 * @param {{ data: any, name: string, busy: boolean, onClose: () => void, onAsk: (body: { placeId: string, inMinutes: 0 | 10 | 20 }) => void }} props
 */
function MeetPicker({ data, name, busy, onClose, onAsk }) {
  const [placeId, setPlaceId] = useState(
    /** @type {string | null} */ (data.places.at(0)?.id ?? null),
  );
  const [when, setWhen] = useState(/** @type {0 | 10 | 20} */ (10));
  return (
    <Modal open onClose={onClose} title={t('meet.picker.title')}>
      <form
        className="w-stack"
        data-testid="meet-picker"
        onSubmit={(e) => {
          e.preventDefault();
          if (placeId) onAsk({ placeId, inMinutes: when });
        }}
      >
        {data.mapUrl ? (
          <div className="w-meet__map" role="img" aria-label={t('meet.picker.map')}>
            <img src={data.mapUrl} alt="" />
            {data.places.map((/** @type {any} */ p) => (
              <button
                key={p.id}
                type="button"
                className={`w-meet__pin${p.id === placeId ? ' w-meet__pin--on' : ''}`}
                style={{ left: `${p.x}%`, top: `${p.y}%` }}
                aria-label={p.name}
                aria-pressed={p.id === placeId}
                onClick={() => setPlaceId(p.id)}
              >
                <Icon icon={icons.area} size={20} />
              </button>
            ))}
          </div>
        ) : null}
        <fieldset className="w-free__choices">
          <legend className="w-free__legend">{t('meet.picker.list')}</legend>
          {data.places.map((/** @type {any} */ p) => (
            <label key={p.id} className="w-meet__place">
              <input
                type="radio"
                name="meet-place"
                checked={placeId === p.id}
                onChange={() => setPlaceId(p.id)}
              />
              <span>
                <span className="w-meet__place-name">{p.name}</span>
                {p.note ? <span className="w-muted"> · {p.note}</span> : null}
              </span>
            </label>
          ))}
        </fieldset>
        <fieldset className="w-free__choices">
          <legend className="w-free__legend">{t('meet.picker.when')}</legend>
          <div className="w-free__choice-row" role="radiogroup" aria-label={t('meet.picker.when')}>
            {MEET_TIMES.map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={when === m}
                className="w-free__choice"
                onClick={() => setWhen(m)}
              >
                {t(
                  /** @type {MessageKey} */ (new Map(Object.entries(MEET_TIME_KEY)).get(String(m))),
                )}
              </button>
            ))}
          </div>
        </fieldset>
        <Button type="submit" loading={busy} disabled={!placeId} data-testid="meet-ask-send">
          {t('meet.picker.ask', { name })}
        </Button>
        <p className="w-free__note">{t('meet.picker.note')}</p>
      </form>
    </Modal>
  );
}

/**
 * A `meet` message in the chat history (`chat.messageRenderers`): a short neutral line. The
 * live plan and its buttons are in the bar above the composer.
 * @param {{ message: { body: string } }} props
 */
export function MeetCard({ message }) {
  const card = parseGameCard(message.body);
  if (!card) return null;
  /** @type {string} */
  let text = '';
  if (card.c === 'ask') {
    text = `${t('meet.card.ask', { place: String(card.p ?? '') })} ${
      typeof card.at === 'string' ? t('meet.card.at', { time: clockTime(card.at) }) : ''
    }`;
  } else if (card.c === 'ok') text = t('meet.card.ok');
  else if (card.c === 'no') text = t('meet.card.declined');
  else if (card.c === 'cancel') text = t('meet.card.cancelled');
  else return null;
  return (
    <p className="w-meet__card" data-testid="meet-card">
      <Icon icon={icons.area} size={16} />
      {text}
    </p>
  );
}
