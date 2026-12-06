// @ts-check
import { GOSSIP_REACTIONS, useGossipReaction, useReportGossipPost } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Card, Modal, Toast } from '@vouch/ui-web';
import { useState } from 'react';
import { REPORT_REASONS } from './reasons.js';

/** "3h ago" style age, without importing a date library. @param {string} iso */
function ago(iso) {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours}h` : `${Math.round(hours / 24)}d`;
}

/**
 * One Gossip post: a nickname, the text, an age, the five reactions with counts, and Report.
 * Nothing here can show who wrote it: the API never sends an author. With `compact` the card is
 * the club-feed version (distinct style and the "☕ Gossip" label, reactions still work).
 * @param {{ post: any, compact?: boolean, onReported?: (id: string) => void }} props
 */
export function GossipCard({ post, compact = false, onReported }) {
  const { react, clear } = useGossipReaction();
  const report = useReportGossipPost();
  const [reporting, setReporting] = useState(false);
  const [note, setNote] = useState('');

  /** @param {string} id */
  function toggle(id) {
    if (post.myReaction === id) clear.mutate(post.id);
    else react.mutate({ id: post.id, reaction: /** @type {any} */ (id) });
  }

  return (
    <Card
      as="article"
      className={`w-gossip-card${compact ? ' w-gossip-card--feed' : ''}`}
      aria-label={t('gossip.post.label', { nickname: post.nickname, when: ago(post.postedAt) })}
    >
      {compact ? <p className="w-gossip-card__tag">{t('gossip.feed.label')}</p> : null}
      <header className="w-gossip-card__head">
        <strong className="w-gossip-card__nick">{post.nickname}</strong>
        <time className="w-muted" dateTime={post.postedAt}>
          {ago(post.postedAt)}
        </time>
      </header>
      <p className="w-gossip-card__body">{post.body}</p>
      <div className="w-gossip-card__bar" role="group" aria-label={t('gossip.reaction.bar')}>
        {GOSSIP_REACTIONS.map((r) => (
          <button
            key={r.id}
            type="button"
            className={`w-gossip-react${post.myReaction === r.id ? ' w-gossip-react--on' : ''}`}
            aria-pressed={post.myReaction === r.id}
            aria-label={`${t(r.labelKey)}: ${post.reactions[r.id]}`}
            onClick={() => toggle(r.id)}
          >
            <span aria-hidden="true">{r.emoji}</span>
            <span>{post.reactions[r.id]}</span>
          </button>
        ))}
        {post.mine ? null : (
          <button type="button" className="w-gossip-report" onClick={() => setReporting(true)}>
            {t('gossip.report')}
          </button>
        )}
      </div>
      {reporting ? (
        <Modal open onClose={() => setReporting(false)} title={t('gossip.report.title')}>
          <div className="w-stack">
            {REPORT_REASONS.map(([value, key]) => (
              <Button
                key={value}
                variant="secondary"
                loading={report.isPending}
                onClick={() =>
                  report.mutate(
                    { id: post.id, reason: value },
                    {
                      onSuccess: () => {
                        setReporting(false);
                        setNote(t('gossip.report.thanks'));
                        onReported?.(post.id);
                      },
                    },
                  )
                }
              >
                {t(key)}
              </Button>
            ))}
            <Button variant="ghost" onClick={() => setReporting(false)}>
              {t('gossip.report.cancel')}
            </Button>
          </div>
        </Modal>
      ) : null}
      {note ? <Toast message={note} tone="success" onDismiss={() => setNote('')} /> : null}
    </Card>
  );
}
