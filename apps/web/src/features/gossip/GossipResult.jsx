// @ts-check
import { t } from '@vouch/i18n';
import { Button, Card } from '@vouch/ui-web';
import { GossipSupport } from './GossipSupport.jsx';

/**
 * What happened to a post, in words that name the rule and never a word or a score
 * (ADR 0075). Self-harm and sexual-violence posts get the support screen instead of a refusal.
 * @param {{ post: any, onDone: () => void }} props
 */
export function GossipResult({ post, onDone }) {
  const kind = post.notice.kind;
  if (kind === 'support_self_harm') return <GossipSupport kind="self_harm" />;
  if (kind === 'support_sexual_violence') return <GossipSupport kind="sexual_violence" />;
  const key =
    kind === 'identity'
      ? `gossip.result.identity.${post.notice.rule ?? 'name'}`
      : kind === 'community_rules'
        ? 'gossip.result.rules'
        : kind === 'under_review'
          ? 'gossip.result.underReview'
          : kind === 'checking'
            ? 'gossip.result.checking'
            : 'gossip.result.live';
  return (
    <Card as="section" role="status" aria-live="polite">
      <p>{t(/** @type {any} */ (key))}</p>
      {kind === 'checking' ? null : <Button onClick={onDone}>{t('gossip.result.dismiss')}</Button>}
    </Card>
  );
}
