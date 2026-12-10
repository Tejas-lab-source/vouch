// @ts-check
import { codeKey, costText, eventStatusKey } from '@vouch/features-core';
import { t, tx } from '@vouch/i18n';
import { Chip } from '@vouch/ui-web';

/**
 * One event in a list: title, when, area and city (never an address), cost, who is going.
 * @param {{ event: any, onOpen: (eventId: string) => void }} props
 */
export function EventCard({ event, onOpen }) {
  const [costKey, costValues] = costText(event.cost);
  const status = eventStatusKey(event.status);
  return (
    <li className="w-card w-stack">
      {event.coverUrl ? (
        <img
          src={event.coverUrl}
          alt=""
          className="w-event-cover"
          loading="lazy"
          width={400}
          height={225}
        />
      ) : null}
      <h3 className="w-subtitle">
        <button
          type="button"
          className="v-button v-button--ghost"
          onClick={() => onOpen(event.eventId)}
        >
          <span aria-hidden="true">{event.emoji} </span>
          {event.title}
        </button>
      </h3>
      <p className="w-muted">
        {new Date(event.startsAt).toLocaleString()} ·{' '}
        {t('events.card.where', { area: event.area, city: event.city })}
      </p>
      <div className="w-row">
        <Chip>{tx(costKey, costValues)}</Chip>
        <Chip>{tx(`events.host.badge.${codeKey(event.badge)}`)}</Chip>
        {event.womenOnly ? <Chip>{t('events.card.women')}</Chip> : null}
        {event.alcohol ? (
          <Chip>{t('events.card.alcohol', { age: event.minAge ?? 18 })}</Chip>
        ) : null}
        {event.clubEvent ? <Chip>{t('events.card.clubEvent')}</Chip> : null}
        {event.full ? <Chip>{t('events.card.full')}</Chip> : null}
        {status ? <Chip>{tx(status)}</Chip> : null}
      </div>
      <p className="w-muted">{t('events.card.going', { count: event.goingCount })}</p>
    </li>
  );
}
