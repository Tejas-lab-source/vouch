// @ts-check
import { RADAR_BANDS } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Chip, ListItem } from '@vouch/ui-web';

/**
 * The same people as the rings, as a list, for screen readers and anyone who prefers it. In the
 * server's order (which does not follow distance), each with its band.
 * @param {{ cards: any[], onOpen: (card: any) => void }} props
 */
export function RadarList({ cards, onOpen }) {
  return (
    <section aria-labelledby="radar-list">
      <h2 id="radar-list" className="w-subtitle">
        {t('radar.list.title')}
      </h2>
      <ul className="w-list">
        {cards.map((item) => {
          const band = RADAR_BANDS.find((b) => b.band === item.band);
          return (
            <li key={item.card.userId} className="w-list__row">
              <button type="button" className="w-list__button" onClick={() => onOpen(item)}>
                <ListItem
                  title={`${item.card.name}, ${item.card.age}`}
                  subtitle={
                    item.activity === 'now'
                      ? t('radar.card.activeNow')
                      : t('radar.card.activeRecently')
                  }
                />
                <Chip>{band ? t(band.labelKey) : ''}</Chip>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
