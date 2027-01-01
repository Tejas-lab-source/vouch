// @ts-check
import { catalogLabel, t } from '@vouch/i18n';
import { Text } from '@vouch/ui-native';
import { View } from 'react-native';
import { Choice } from '../../shared/ui/Choice.jsx';

/**
 * Phase 33 (Stage 5, `likes.target.v1`): optionally point a like at one photo or answer. Taps
 * only, no text; tap again to clear. Seen by the other person only after a match.
 * @param {{
 *   card: import('@vouch/features-core').ProfileCard,
 *   picked: import('@vouch/features-core').LikedItemPick | null,
 *   onPick: (pick: import('@vouch/features-core').LikedItemPick | null) => void,
 * }} props
 */
export function LikeItemPicker({ card, picked, onPick }) {
  const photos = card.view === 'preview' ? [] : card.photos;
  const prompts = card.prompts ?? [];
  if (photos.length === 0 && prompts.length === 0) return null;
  /** @param {import('@vouch/features-core').LikedItemPick} pick */
  const isPicked = (pick) => JSON.stringify(pick) === JSON.stringify(picked);
  /** @param {import('@vouch/features-core').LikedItemPick} pick */
  const toggle = (pick) => onPick(isPicked(pick) ? null : pick);
  return (
    <View>
      <Text variant="caption" muted>
        {t('simple.likeItem.pick')}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {photos.map((photo, index) => {
          const pick = /** @type {const} */ ({ kind: 'photo', index });
          return (
            <Choice
              key={`photo-${photo.w400}`}
              kind="checkbox"
              label={`${t('simple.likeItem.photo')} ${index + 1}`}
              selected={isPicked(pick)}
              onPress={() => toggle(pick)}
            />
          );
        })}
        {prompts.map((p) => {
          const pick = /** @type {const} */ ({ kind: 'prompt', promptId: p.promptId });
          return (
            <Choice
              key={`prompt-${p.promptId}`}
              kind="checkbox"
              wide
              label={`${t('simple.likeItem.prompt')}: ${catalogLabel('prompt', p.promptId)}`}
              selected={isPicked(pick)}
              onPress={() => toggle(pick)}
            />
          );
        })}
      </View>
    </View>
  );
}
