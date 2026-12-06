// @ts-check
import { RADAR_BANDS } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Chip, ListItem, Text } from '@vouch/ui-native';
import { View } from 'react-native';

/**
 * The same people as the rings, as a list (the accessible alternative), in the server's order.
 * @param {{ cards: any[], onOpen: (card: any) => void }} props
 */
export function RadarList({ cards, onOpen }) {
  return (
    <View accessibilityLabel={t('radar.list.title')}>
      <Text variant="h2">{t('radar.list.title')}</Text>
      {cards.map((item) => {
        const band = RADAR_BANDS.find((b) => b.band === item.band);
        return (
          <ListItem
            key={item.card.userId}
            title={`${item.card.name}, ${item.card.age}`}
            subtitle={
              item.activity === 'now' ? t('radar.card.activeNow') : t('radar.card.activeRecently')
            }
            accessibilityLabel={`${item.card.name}, ${item.card.age}, ${band ? t(band.labelKey) : ''}`}
            trailing={<Chip>{band ? t(band.labelKey) : ''}</Chip>}
            onPress={() => onOpen(item)}
          />
        );
      })}
    </View>
  );
}
