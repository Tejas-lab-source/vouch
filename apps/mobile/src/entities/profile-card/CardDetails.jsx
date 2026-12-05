// @ts-check
import { useMyProfile } from '@vouch/features-core';
import { catalogLabel, enumLabel, t } from '@vouch/i18n';
import { Chip, Text, useTheme } from '@vouch/ui-native';
import { View } from 'react-native';

/**
 * The Profile v2 part of a card (Phase 16): what they are looking for, interests (the ones you
 * share are marked by comparing with your own list on this device), prompts, lifestyle,
 * languages, home state, height, course and, only when its owner chose to show it, the
 * relationship style. Only what was answered is shown.
 * @param {{ card: Partial<import('@vouch/features-core').ProfileCard>, viewerInterests?: readonly number[] }} props
 */
export function CardDetails({ card, viewerInterests }) {
  const { space, colors } = useTheme();
  const mine = useMyProfile();
  const own = new Set(viewerInterests ?? mine.data?.interests ?? []);
  const lifestyle = Object.entries(card.lifestyle ?? {}).filter(([, v]) => v && v !== 'prefer_not');
  return (
    <View style={{ gap: space[3] }}>
      {card.lookingFor ? (
        <Text>
          <Text weight={600}>{t('profile.card.lookingFor')}: </Text>
          {enumLabel('lookingFor', card.lookingFor)}
        </Text>
      ) : null}
      {card.relationshipStyle ? (
        <Text>
          <Text weight={600}>{t('profile.style.label')}: </Text>
          {enumLabel('relationshipStyle', card.relationshipStyle)}
        </Text>
      ) : null}
      {(card.prompts ?? []).map((p) => (
        <View key={p.promptId}>
          <Text variant="caption" muted>
            {catalogLabel('prompt', p.promptId)}
          </Text>
          <Text>{p.answer}</Text>
        </View>
      ))}
      {(card.interests ?? []).length > 0 ? (
        <View>
          <Text variant="caption" muted>
            {t('profile.card.interests')}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
            {(card.interests ?? []).map((id) => (
              <View
                key={id}
                accessibilityLabel={
                  own.has(id)
                    ? `${catalogLabel('interest', id)}, ${t('profile.card.shared')}`
                    : catalogLabel('interest', id)
                }
                style={
                  own.has(id)
                    ? { borderWidth: 1.5, borderColor: colors.primaryText, borderRadius: 999 }
                    : undefined
                }
              >
                <Chip>{catalogLabel('interest', id)}</Chip>
              </View>
            ))}
          </View>
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        {lifestyle.map(([key, value]) => (
          <Chip key={key}>{enumLabel(/** @type {any} */ (key), String(value))}</Chip>
        ))}
        {card.homeState ? (
          <Chip>{`${t('profile.card.from')} ${catalogLabel('state', card.homeState)}`}</Chip>
        ) : null}
        {card.course ? <Chip>{catalogLabel('course', card.course)}</Chip> : null}
        {card.heightCm ? <Chip>{t('profile.card.height', { cm: card.heightCm })}</Chip> : null}
        {(card.languages ?? []).length > 0 ? (
          <Chip>
            {`${t('profile.card.languages')}: ${(card.languages ?? []).map((id) => catalogLabel('language', id)).join(', ')}`}
          </Chip>
        ) : null}
      </View>
    </View>
  );
}
