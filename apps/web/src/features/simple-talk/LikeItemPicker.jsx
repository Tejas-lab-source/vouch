// @ts-check
import { catalogLabel, t } from '@vouch/i18n';

/**
 * Phase 33 (Stage 5, `likes.target.v1`): optionally point a like at one photo or one answer on
 * this card. Taps only, no text. Tap again to clear. Nothing is sent until Like is pressed, and
 * the other person sees it only after a match.
 * @param {{
 *   card: import('@vouch/features-core').ProfileCard,
 *   picked: import('@vouch/features-core').LikedItemPick | null,
 *   onPick: (pick: import('@vouch/features-core').LikedItemPick | null) => void,
 * }} props
 */
export function LikeItemPicker({ card, picked, onPick }) {
  // A preview card (private profile before a match) takes no photo likes (server rule).
  const photos = card.view === 'preview' ? [] : card.photos;
  const prompts = card.prompts ?? [];
  if (photos.length === 0 && prompts.length === 0) return null;
  /** @param {import('@vouch/features-core').LikedItemPick} pick */
  const isPicked = (pick) => JSON.stringify(pick) === JSON.stringify(picked);
  /** @param {import('@vouch/features-core').LikedItemPick} pick */
  const toggle = (pick) => onPick(isPicked(pick) ? null : pick);
  return (
    <section className="w-like-pick" aria-label={t('simple.likeItem.pick')}>
      <p className="v-field__hint">{t('simple.likeItem.pick')}</p>
      <div className="w-tapchips">
        {photos.map((photo, index) => {
          const pick = /** @type {const} */ ({ kind: 'photo', index });
          return (
            <button
              key={`photo-${photo.w400}`}
              type="button"
              className="w-tapchip w-like-pick__photo"
              aria-pressed={isPicked(pick)}
              aria-label={`${t('simple.likeItem.photo')} ${index + 1}`}
              onClick={() => toggle(pick)}
            >
              <img src={photo.w400} alt="" width={40} height={40} />
            </button>
          );
        })}
        {prompts.map((p) => {
          const pick = /** @type {const} */ ({ kind: 'prompt', promptId: p.promptId });
          return (
            <button
              key={`prompt-${p.promptId}`}
              type="button"
              className="w-tapchip"
              aria-pressed={isPicked(pick)}
              onClick={() => toggle(pick)}
            >
              {`${t('simple.likeItem.prompt')}: ${catalogLabel('prompt', p.promptId)}`}
            </button>
          );
        })}
      </div>
    </section>
  );
}
