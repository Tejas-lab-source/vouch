// @ts-check
import {
  gossipErrorKind,
  useDeleteGossipPost,
  useGossipEnabled,
  useGossipName,
  useGossipPosts,
  useGossipSettings,
  useMyGossipPosts,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Card, EmptyState, Illustration, Skeleton, Toast } from '@vouch/ui-web';
import { useState } from 'react';
import { GossipComposer } from '../../features/gossip/GossipComposer.jsx';
import { GossipConsent } from '../../features/gossip/GossipConsent.jsx';
import { GossipCard } from '../../widgets/gossip/GossipCard.jsx';

/** @param {{ post: any }} props */
function MyPost({ post }) {
  const del = useDeleteGossipPost();
  const [confirm, setConfirm] = useState(false);
  const key = /** @type {const} */ ({
    checking: 'gossip.status.checking',
    live: 'gossip.status.live',
    under_review: 'gossip.status.underReview',
    not_published: 'gossip.status.notPublished',
    expired: 'gossip.status.expired',
  })[/** @type {'live'} */ (post.status)];
  return (
    <Card as="article" className="w-gossip-card">
      <header className="w-gossip-card__head">
        <strong className="w-gossip-card__nick">{post.nickname}</strong>
        <span className={`w-gossip-status w-gossip-status--${post.status}`}>{t(key)}</span>
      </header>
      <p className="w-gossip-card__body">{post.body}</p>
      {confirm ? (
        <div className="w-row" role="group" aria-label={t('gossip.mine.deleteConfirm')}>
          <p>{t('gossip.mine.deleteConfirm')}</p>
          <Button variant="danger" loading={del.isPending} onClick={() => del.mutate(post.id)}>
            {t('gossip.mine.delete')}
          </Button>
          <Button variant="ghost" onClick={() => setConfirm(false)}>
            {t('gossip.report.cancel')}
          </Button>
        </div>
      ) : (
        <Button variant="ghost" onClick={() => setConfirm(true)}>
          {t('gossip.mine.delete')}
        </Button>
      )}
    </Card>
  );
}

/** The Gossip tab (Phase 19). The page says "not available" while `gossip.v1` is off. */
export function GossipPage() {
  const enabled = useGossipEnabled();
  const name = useGossipName();
  const settings = useGossipSettings({ enabled });
  const posts = useGossipPosts({ enabled });
  const mine = useMyGossipPosts({ enabled });
  const [tab, setTab] = useState(/** @type {'feed' | 'mine'} */ ('feed'));
  const [composing, setComposing] = useState(false);
  const [hidden, setHidden] = useState(/** @type {ReadonlySet<string>} */ (new Set()));

  if (!enabled) return <EmptyState title={t('gossip.notAvailable')} />;
  if (settings.isLoading) return <Skeleton height={200} />;
  const kind = settings.error ? gossipErrorKind(settings.error) : null;
  if (kind === 'restricted' || kind === 'disabled') {
    return (
      <div className="w-page w-page--narrow">
        <EmptyState title={t('gossip.restricted')} />
      </div>
    );
  }
  const cfg = settings.data;
  const visible = posts.posts.filter((/** @type {any} */ p) => !hidden.has(p.id));

  return (
    <div className="w-page w-page--narrow w-stack w-gossip">
      <h1 className="w-title">{t('gossip.title', { name })}</h1>
      <p className="w-muted">{t('gossip.intro')}</p>
      <div className="w-segmented" role="group" aria-label={t('gossip.title', { name })}>
        {
          /** @type {const} */ ([
            ['feed', 'gossip.tab.feed'],
            ['mine', 'gossip.tab.mine'],
          ]).map(([v, key]) => (
            <button
              key={v}
              type="button"
              className={`w-segmented__item${tab === v ? ' w-segmented__item--on' : ''}`}
              aria-pressed={tab === v}
              onClick={() => setTab(v)}
            >
              {t(key)}
            </button>
          ))
        }
      </div>

      {cfg && !cfg.consent ? (
        <GossipConsent consentVersion={cfg.consentVersion} />
      ) : composing && cfg ? (
        <div className="w-stack">
          <GossipComposer min={cfg.minChars} max={cfg.maxChars} />
          <Button variant="ghost" onClick={() => setComposing(false)}>
            {t('gossip.report.cancel')}
          </Button>
        </div>
      ) : (
        <Button onClick={() => setComposing(true)}>{t('gossip.compose.title')}</Button>
      )}

      {tab === 'feed' ? (
        <section className="w-stack" aria-label={t('gossip.tab.feed')}>
          {posts.isLoading ? (
            <div aria-busy="true" aria-label={t('common.loading')}>
              <Skeleton height={120} />
              <Skeleton height={120} />
            </div>
          ) : null}
          {posts.isError ? (
            <EmptyState
              title={t('gossip.error')}
              action={<Button onClick={() => void posts.refetch()}>{t('common.retry')}</Button>}
            />
          ) : null}
          {posts.isSuccess && visible.length === 0 ? (
            <EmptyState
              art={<Illustration name="campus" className="w-empty-art" />}
              title={t('gossip.empty.title')}
              body={t('gossip.empty.body')}
            />
          ) : null}
          {visible.map((/** @type {any} */ post) => (
            <GossipCard
              key={post.id}
              post={post}
              onReported={(id) => setHidden((s) => new Set([...s, id]))}
            />
          ))}
          {posts.hasNextPage ? (
            <Button
              variant="secondary"
              loading={posts.isFetchingNextPage}
              onClick={() => void posts.fetchNextPage()}
            >
              {t('gossip.more')}
            </Button>
          ) : null}
        </section>
      ) : (
        <section className="w-stack" aria-label={t('gossip.tab.mine')}>
          {mine.isSuccess && mine.posts.length === 0 ? (
            <EmptyState title={t('gossip.mine.empty')} />
          ) : null}
          {mine.isError ? <Toast tone="error" message={t('gossip.error')} /> : null}
          {mine.posts.map((/** @type {any} */ post) => (
            <MyPost key={post.id} post={post} />
          ))}
        </section>
      )}
    </div>
  );
}
