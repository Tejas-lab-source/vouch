// @ts-check
import { freshMatches, useConversations, useLikesCount, useMatches } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Avatar } from '@vouch/ui-web';
import { Link, useNavigate } from 'react-router';

/**
 * Phase 33 (Stage 4, `nav.simple.v1`): new matches at the top of Chats, so there is no separate
 * Matches tab. "See all" opens the Matches page (likes and the full list), which still works.
 */
export function NewMatches() {
  const list = useMatches();
  const conversations = useConversations();
  const likes = useLikesCount();
  const navigate = useNavigate();
  const fresh = freshMatches(list.matches, conversations.conversations);
  if (fresh.length === 0 && !likes.data) return null;
  return (
    <section aria-labelledby="chats-new-matches" className="w-chats-new">
      <div className="w-row w-row--between">
        <h2 id="chats-new-matches" className="w-subtitle">
          {t('matches.new')}
        </h2>
        <Link to="/matches">{t('simple.nav.seeAll')}</Link>
      </div>
      {fresh.length > 0 ? (
        <ul className="w-new-matches">
          {fresh.map((m) => (
            <li key={m.matchId}>
              <button
                type="button"
                className="w-new-match"
                aria-label={t('matches.open', { name: m.user.name })}
                onClick={() => navigate(`/chats/${m.conversationId ?? m.matchId}`)}
              >
                <Avatar
                  src={m.user.photos.at(0)?.w400 ?? null}
                  alt=""
                  name={m.user.name}
                  size={64}
                />
                <span aria-hidden="true">{m.user.name}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
