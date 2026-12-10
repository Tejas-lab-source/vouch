// @ts-check
import { codeKey, costText, eventStatusKey } from '@vouch/features-core';
import { t, tx } from '@vouch/i18n';
import { Card, Chip, Text, useTheme } from '@vouch/ui-native';
import { Image, Pressable, View } from 'react-native';

/**
 * One event in a list: title, when, area and city (never an address), cost, who is going.
 * @param {{ event: any, onOpen: (eventId: string) => void }} props
 */
export function EventCard({ event, onOpen }) {
  const { space, minTouchTarget } = useTheme();
  const [costKey, costValues] = costText(event.cost);
  const status = eventStatusKey(event.status);
  return (
    <Card>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={event.title}
        onPress={() => onOpen(event.eventId)}
        style={{ gap: space[2], minHeight: minTouchTarget }}
      >
        {event.coverUrl ? (
          <Image
            source={{ uri: event.coverUrl }}
            accessibilityIgnoresInvertColors
            accessibilityLabel={t('events.card.cover')}
            style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: 12 }}
          />
        ) : null}
        <Text variant="h2">{`${event.emoji} ${event.title}`}</Text>
        <Text muted>
          {`${new Date(event.startsAt).toLocaleString()} · ${t('events.card.where', { area: event.area, city: event.city })}`}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[1] }}>
          <Chip>{tx(costKey, costValues)}</Chip>
          <Chip>{tx(`events.host.badge.${codeKey(event.badge)}`)}</Chip>
          {event.womenOnly ? <Chip>{t('events.card.women')}</Chip> : null}
          {event.alcohol ? (
            <Chip>{t('events.card.alcohol', { age: event.minAge ?? 18 })}</Chip>
          ) : null}
          {event.clubEvent ? <Chip>{t('events.card.clubEvent')}</Chip> : null}
          {event.full ? <Chip>{t('events.card.full')}</Chip> : null}
          {status ? <Chip>{tx(status)}</Chip> : null}
        </View>
        <Text muted>{t('events.card.going', { count: event.goingCount })}</Text>
      </Pressable>
    </Card>
  );
}
