// @ts-check
import { dotPosition, RADAR_BANDS } from '@vouch/features-core';
import { t } from '@vouch/i18n';

/**
 * The rings: Very close, Nearby, Around, and a dot for each person at the server's angle inside
 * their ring. The sweep only runs when the person has not asked for reduced motion (the CSS).
 * Rings carry no numbers; dots are buttons (the list view is the screen-reader alternative).
 * @param {{ cards: any[], onOpen: (card: any) => void }} props
 */
export function RadarScope({ cards, onOpen }) {
  return (
    <div className="w-radar" role="group" aria-label={t('radar.rings.label')}>
      <svg className="w-radar__rings" viewBox="-1 -1 2 2" aria-hidden="true" focusable="false">
        <circle className="w-radar__sweep" r="0.96" cx="0" cy="0" />
        {[...RADAR_BANDS].reverse().map(({ band, radius }) => (
          <circle key={band} className="w-radar__ring" r={radius} cx="0" cy="0" />
        ))}
        {RADAR_BANDS.map(({ band, radius, labelKey }) => (
          <text key={band} className="w-radar__label" x="0" y={-radius + 0.07} textAnchor="middle">
            {t(labelKey)}
          </text>
        ))}
      </svg>
      {cards.map((item) => {
        const { x, y } = dotPosition(item.band, item.angle);
        const band = RADAR_BANDS.find((b) => b.band === item.band);
        return (
          <button
            key={item.card.userId}
            type="button"
            className="w-radar__dot"
            data-band={item.band}
            data-now={item.activity === 'now'}
            style={{ left: `${50 + x * 50}%`, top: `${50 + y * 50}%` }}
            aria-label={t('radar.dot.label', {
              name: item.card.name,
              age: item.card.age,
              band: band ? t(band.labelKey) : '',
            })}
            onClick={() => onOpen(item)}
          >
            {item.card.photos.at(0) ? (
              <img src={item.card.photos[0].w400} alt="" width={40} height={40} />
            ) : (
              <span aria-hidden="true">{item.card.name.slice(0, 1)}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
