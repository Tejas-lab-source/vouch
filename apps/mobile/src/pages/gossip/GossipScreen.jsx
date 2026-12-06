// @ts-check
import {
  GOSSIP_REACTIONS,
  gossipErrorKind,
  useDeleteGossipPost,
  useGossipComposer,
  useGossipEnabled,
  useGossipHints,
  useGossipName,
  useGossipNicknames,
  useGossipPosts,
  useGossipReaction,
  useGossipSettings,
  useGossipConsent,
  useGossipSupport,
  useMyGossipPosts,
  useReportGossipPost,
  GOSSIP_REPORT_REASONS,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Card, EmptyState, Sheet, Skeleton, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { FlatList, Pressable, TextInput, View } from 'react-native';
import { Choice } from '../../shared/ui/Choice.jsx';
import { CampusIllustration } from '../../shared/ui/Illustration.jsx';
import { ScreenHeader } from '../../shared/ui/ScreenHeader.jsx';

/** "3h" style age. @param {string} iso */
function ago(iso) {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours}h` : `${Math.round(hours / 24)}d`;
}

/** @param {{ post: any }} props */
function PostCard({ post }) {
  const { space, colors, radius, minTouchTarget } = useTheme();
  const { react, clear } = useGossipReaction();
  const report = useReportGossipPost();
  const [reporting, setReporting] = useState(false);
  const [done, setDone] = useState(false);
  if (done) return null;
  return (
    <Card>
      <View
        accessible
        accessibilityLabel={t('gossip.post.label', {
          nickname: post.nickname,
          when: ago(post.postedAt),
        })}
        style={{ gap: space[2] }}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text variant="label">{post.nickname}</Text>
          <Text muted>{ago(post.postedAt)}</Text>
        </View>
        <Text>{post.body}</Text>
      </View>
      <View
        accessibilityRole="toolbar"
        accessibilityLabel={t('gossip.reaction.bar')}
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2], marginTop: space[2] }}
      >
        {GOSSIP_REACTIONS.map((r) => {
          const on = post.myReaction === r.id;
          return (
            <Pressable
              key={r.id}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${t(r.labelKey)}: ${post.reactions[r.id]}`}
              onPress={() =>
                on ? clear.mutate(post.id) : react.mutate({ id: post.id, reaction: r.id })
              }
              style={{
                minHeight: minTouchTarget,
                minWidth: minTouchTarget,
                paddingHorizontal: space[3],
                justifyContent: 'center',
                borderRadius: radius.chip,
                borderWidth: 1.5,
                borderColor: on ? colors.primary : colors.borderSubtle,
              }}
            >
              <Text>
                {r.emoji} {post.reactions[r.id]}
              </Text>
            </Pressable>
          );
        })}
        {post.mine ? null : (
          <Button
            compact
            variant="ghost"
            title={t('gossip.report')}
            onPress={() => setReporting(true)}
          />
        )}
      </View>
      <Sheet open={reporting} onClose={() => setReporting(false)} title={t('gossip.report.title')}>
        {GOSSIP_REPORT_REASONS.map(([value, key]) => (
          <Choice
            key={value}
            wide
            label={t(key)}
            selected={false}
            onPress={() =>
              report.mutate(
                { id: post.id, reason: value },
                {
                  onSuccess: () => {
                    setReporting(false);
                    setDone(true);
                  },
                },
              )
            }
          />
        ))}
      </Sheet>
    </Card>
  );
}

/** @param {{ kind: 'self_harm' | 'sexual_violence' }} props */
function Support({ kind }) {
  const { space } = useTheme();
  const support = useGossipSupport();
  const data = kind === 'self_harm' ? support.data?.selfHarm : support.data?.sexualViolence;
  return (
    <Card>
      <View style={{ gap: space[2] }}>
        <Text variant="h2">
          {t(
            kind === 'self_harm'
              ? 'gossip.support.selfHarm.title'
              : 'gossip.support.sexualViolence.title',
          )}
        </Text>
        <Text>
          {t(
            kind === 'self_harm'
              ? 'gossip.support.selfHarm.body'
              : 'gossip.support.sexualViolence.body',
          )}
        </Text>
        {data && data.resources.length > 0 ? (
          data.resources.map((/** @type {any} */ r) => (
            <Text key={r.label}>
              {[r.label, r.phone, r.email, r.url].filter(Boolean).join(' · ')}
            </Text>
          ))
        ) : (
          <Text muted>{t('gossip.support.none')}</Text>
        )}
        {data?.supportEmail ? (
          <Text muted>{t('gossip.support.email', { email: data.supportEmail })}</Text>
        ) : null}
      </View>
    </Card>
  );
}

/** @param {{ post: any, onDone: () => void }} props */
function Result({ post, onDone }) {
  const kind = post.notice.kind;
  if (kind === 'support_self_harm') return <Support kind="self_harm" />;
  if (kind === 'support_sexual_violence') return <Support kind="sexual_violence" />;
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
    <Card>
      <Text accessibilityRole="alert">{t(/** @type {any} */ (key))}</Text>
      {kind === 'checking' ? null : <Button title={t('gossip.result.dismiss')} onPress={onDone} />}
    </Card>
  );
}

const HINT_KEYS = new Map(
  /** @type {[string, string][]} */ ([
    ['name', 'gossip.hint.name'],
    ['phone', 'gossip.hint.phone'],
    ['email', 'gossip.hint.email'],
    ['handle', 'gossip.hint.handle'],
    ['link', 'gossip.hint.link'],
    ['roll', 'gossip.hint.roll'],
    ['room', 'gossip.hint.room'],
  ]),
);

/** @param {{ min: number, max: number }} props */
function Composer({ min, max }) {
  const { space, colors, radius } = useTheme();
  const nicknames = useGossipNicknames();
  const [nickname, setNickname] = useState('');
  const [body, setBody] = useState('');
  const [result, setResult] = useState(/** @type {any} */ (null));
  const [error, setError] = useState('');
  const hints = useGossipHints(body);
  const { submit, isPending } = useGossipComposer();
  const mine = useMyGossipPosts({ enabled: result?.post.status === 'checking' });
  const watched = result
    ? (mine.posts.find((/** @type {any} */ p) => p.id === result.post.id) ?? result.post)
    : null;
  if (result && watched && watched.status !== result.post.status) {
    setResult({ ...result, post: watched });
  }
  const length = [...body.trim()].length;
  const canSend = nickname !== '' && length >= min && length <= max && !isPending;

  async function send() {
    setError('');
    try {
      const answer = await submit({ nickname, body: body.trim() });
      setResult(answer);
      if (answer.post.status !== 'not_published') setBody('');
    } catch (e) {
      const kind = gossipErrorKind(e);
      setError(
        kind === 'tooNew'
          ? t('gossip.error.tooNew')
          : kind === 'cooldown'
            ? t('gossip.error.cooldown')
            : kind === 'dailyLimit'
              ? t('gossip.error.dailyLimit')
              : t('gossip.error.generic'),
      );
    }
  }

  if (result) {
    return result.post.status === 'checking' ? (
      <Card>
        <Text accessibilityRole="alert">{t('gossip.compose.checking')}</Text>
      </Card>
    ) : (
      <Result post={result.post} onDone={() => setResult(null)} />
    );
  }
  return (
    <Card>
      <View style={{ gap: space[2] }}>
        <Text variant="label">{t('gossip.compose.nickname')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {(nicknames.data?.items ?? []).map((/** @type {string} */ n) => (
            <Choice key={n} label={n} selected={n === nickname} onPress={() => setNickname(n)} />
          ))}
        </View>
        <Text muted>{t('gossip.compose.nicknameHint')}</Text>
        <TextInput
          accessibilityLabel={t('gossip.compose.body')}
          placeholder={t('gossip.compose.body')}
          placeholderTextColor={colors.textMuted}
          multiline
          value={body}
          onChangeText={setBody}
          maxLength={max + 50}
          style={{
            minHeight: 96,
            padding: space[3],
            color: colors.text,
            borderWidth: 1.5,
            borderColor: colors.borderSubtle,
            borderRadius: radius.input,
            textAlignVertical: 'top',
          }}
        />
        <Text muted>{t('gossip.compose.counter', { count: length, max })}</Text>
        {hints.map((h) => (
          <Text key={h.rule} accessibilityLiveRegion="polite">
            {t(/** @type {any} */ (HINT_KEYS.get(h.rule) ?? 'gossip.hint.name'))}
          </Text>
        ))}
        <Text muted>{t('gossip.compose.rules')}</Text>
        <Button
          block
          disabled={!canSend}
          loading={isPending}
          title={t('gossip.compose.submit')}
          onPress={() => void send()}
        />
        {error ? <Text accessibilityRole="alert">{error}</Text> : null}
      </View>
    </Card>
  );
}

/** @param {{ post: any }} props */
function MyPost({ post }) {
  const { space } = useTheme();
  const del = useDeleteGossipPost();
  const [confirm, setConfirm] = useState(false);
  const status = /** @type {Record<string, string>} */ ({
    checking: 'gossip.status.checking',
    live: 'gossip.status.live',
    under_review: 'gossip.status.underReview',
    not_published: 'gossip.status.notPublished',
    expired: 'gossip.status.expired',
  });
  return (
    <Card>
      <View style={{ gap: space[2] }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text variant="label">{post.nickname}</Text>
          <Text muted>{t(/** @type {any} */ (status[post.status] ?? 'gossip.status.live'))}</Text>
        </View>
        <Text>{post.body}</Text>
        {confirm ? (
          <>
            <Text>{t('gossip.mine.deleteConfirm')}</Text>
            <Button
              variant="danger"
              loading={del.isPending}
              title={t('gossip.mine.delete')}
              onPress={() => del.mutate(post.id)}
            />
            <Button
              variant="ghost"
              title={t('gossip.report.cancel')}
              onPress={() => setConfirm(false)}
            />
          </>
        ) : (
          <Button
            compact
            variant="ghost"
            title={t('gossip.mine.delete')}
            onPress={() => setConfirm(true)}
          />
        )}
      </View>
    </Card>
  );
}

/** The Gossip tab (Phase 19), shown while the `gossip.v1` flag is on. */
export function GossipScreen() {
  const { space, colors } = useTheme();
  const enabled = useGossipEnabled();
  const name = useGossipName();
  const settings = useGossipSettings({ enabled });
  const posts = useGossipPosts({ enabled });
  const mine = useMyGossipPosts({ enabled });
  const { give } = useGossipConsent();
  const [tab, setTab] = useState(/** @type {'feed' | 'mine'} */ ('feed'));
  const [composing, setComposing] = useState(false);
  const [agreed, setAgreed] = useState(false);
  if (!enabled) return <EmptyState title={t('gossip.notAvailable')} />;
  if (settings.isLoading) return <Skeleton height={200} />;
  const kind = settings.error ? gossipErrorKind(settings.error) : null;
  if (kind === 'restricted' || kind === 'disabled') {
    return <EmptyState title={t('gossip.restricted')} />;
  }
  const cfg = settings.data;
  const data = tab === 'feed' ? posts.posts : mine.posts;

  const header = (
    <View style={{ gap: space[2], paddingBottom: space[3] }}>
      <Text muted>{t('gossip.intro')}</Text>
      <View style={{ flexDirection: 'row' }}>
        <Choice
          label={t('gossip.tab.feed')}
          selected={tab === 'feed'}
          onPress={() => setTab('feed')}
        />
        <Choice
          label={t('gossip.tab.mine')}
          selected={tab === 'mine'}
          onPress={() => setTab('mine')}
        />
      </View>
      {cfg && !cfg.consent ? (
        <Card>
          <View style={{ gap: space[2] }}>
            <Text variant="h2">{t('gossip.consent.title')}</Text>
            <Text>{t('gossip.consent.line')}</Text>
            <Text muted>{t('gossip.consent.draft')}</Text>
            <Choice
              kind="checkbox"
              wide
              label={t('gossip.consent.agree')}
              selected={agreed}
              onPress={() => setAgreed(!agreed)}
            />
            <Button
              block
              disabled={!agreed}
              loading={give.isPending}
              title={t('gossip.consent.agree')}
              onPress={() => give.mutate(cfg.consentVersion)}
            />
            {give.isError ? (
              <Text accessibilityRole="alert">{t('gossip.consent.failed')}</Text>
            ) : null}
          </View>
        </Card>
      ) : composing && cfg ? (
        <>
          <Composer min={cfg.minChars} max={cfg.maxChars} />
          <Button
            variant="ghost"
            title={t('gossip.report.cancel')}
            onPress={() => setComposing(false)}
          />
        </>
      ) : (
        <Button block title={t('gossip.compose.title')} onPress={() => setComposing(true)} />
      )}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScreenHeader title={t('gossip.title', { name })} />
      <FlatList
        contentContainerStyle={{ padding: space[4], gap: space[3] }}
        data={data}
        keyExtractor={(post) => post.id}
        ListHeaderComponent={header}
        renderItem={({ item }) =>
          tab === 'feed' ? <PostCard post={item} /> : <MyPost post={item} />
        }
        onEndReached={() => {
          if (tab === 'feed' && posts.hasNextPage && !posts.isFetchingNextPage)
            void posts.fetchNextPage();
        }}
        refreshing={tab === 'feed' ? posts.isRefetching : mine.isRefetching}
        onRefresh={() => void (tab === 'feed' ? posts.refetch() : mine.refetch())}
        ListEmptyComponent={
          posts.isLoading || mine.isLoading ? (
            <Skeleton height={120} />
          ) : (tab === 'feed' ? posts.isError : mine.isError) ? (
            <EmptyState
              title={t('gossip.error')}
              action={<Button title={t('common.retry')} onPress={() => void posts.refetch()} />}
            />
          ) : tab === 'feed' ? (
            <EmptyState
              art={<CampusIllustration />}
              title={t('gossip.empty.title')}
              body={t('gossip.empty.body')}
            />
          ) : (
            <EmptyState title={t('gossip.mine.empty')} />
          )
        }
      />
    </View>
  );
}
