// @ts-check
import { useMatches, useMyProfile } from '@vouch/features-core';
import { catalogLabel, t } from '@vouch/i18n';

/**
 * Phase 33 (Stage 5, `likes.target.v1`): "Asha liked your photo" at the top of the chat, after a
 * match only (the server sends it only for matches and only while the flag is on).
 * @param {{ conversationId: string, user: import('@vouch/features-core').ProfileCard | null }} props
 */
export function LikedYou({ conversationId, user }) {
  const matches = useMatches();
  const me = useMyProfile();
  const match = matches.matches.find((m) => m.conversationId === conversationId);
  const item = match?.likedItem;
  if (!item || !user) return null;
  if (item.kind === 'prompt') {
    return (
      <p className="w-liked-you">
        {t('simple.likedYour.prompt', {
          name: user.name,
          prompt: catalogLabel('prompt', item.promptId),
        })}
      </p>
    );
  }
  const photo = me.data?.photos.find((p) => p.id === item.photoId);
  return (
    <p className="w-liked-you">
      {photo?.urls ? <img src={photo.urls.w400} alt="" width={40} height={40} /> : null}
      {t('simple.likedYour.photo', { name: user.name })}
    </p>
  );
}
