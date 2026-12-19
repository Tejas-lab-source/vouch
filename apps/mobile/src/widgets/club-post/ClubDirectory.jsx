// @ts-check
import {
  CLUB_SORTS,
  clubCategoryKey,
  isInviteCode,
  useClubCategories,
  useClubDirectory,
  useFollowedClubs,
  useRedeemClubInvite,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Icon,
  Input,
  Skeleton,
  Text,
  icons,
  useTheme,
} from '@vouch/ui-native';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Choice } from '../../shared/ui/Choice.jsx';
import { ClubLogo } from './PostCard.jsx';

const SORT_KEYS = new Map(
  /** @type {const} */ ([
    ['popular', 'clubs.dir.sort.popular'],
    ['active', 'clubs.dir.sort.active'],
    ['new', 'clubs.dir.sort.new'],
  ]),
);

/**
 * A club card: logo, name, category, followers, "Recruiting", a verified tick for a claimed
 * page and "Claim this page" for an unclaimed one. Never names a member.
 * @param {{ club: any }} props
 */
function ClubCard({ club }) {
  const router = useRouter();
  const { space, colors, minTouchTarget } = useTheme();
  return (
    <Card>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={club.name}
        onPress={() => router.push(`/clubs/${club.slug}`)}
        style={{ minHeight: minTouchTarget, flexDirection: 'row', gap: space[3] }}
      >
        <ClubLogo club={club} />
        <View style={{ flex: 1, gap: space[1] }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
            <Text weight={600}>{club.name}</Text>
            {club.verified ? (
              <View accessible accessibilityLabel={t('clubs.dir.verified')}>
                <Icon icon={icons.verified} size={16} color={colors.primary} />
              </View>
            ) : null}
          </View>
          <Text muted>
            {t(clubCategoryKey(club.category))} ·{' '}
            {t('clubs.dir.followers', { count: club.followerCount })}
          </Text>
          <View style={{ flexDirection: 'row', gap: space[2] }}>
            {club.recruiting ? <Badge tone="accent">{t('clubs.dir.recruiting')}</Badge> : null}
            {club.status === 'unclaimed' ? <Text muted>{t('clubs.dir.claim')}</Text> : null}
          </View>
        </View>
      </Pressable>
    </Card>
  );
}

/** Join a club as an editor with an invite code from its admin. */
function InviteForm() {
  const { space } = useTheme();
  const [code, setCode] = useState('');
  const redeem = useRedeemClubInvite();
  const [message, setMessage] = useState(/** @type {string | null} */ (null));
  return (
    <Card>
      <View style={{ gap: space[2] }}>
        <Text variant="h2">{t('clubs.invite.title')}</Text>
        <Input
          label={t('clubs.invite.label')}
          value={code}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={9}
          onChangeText={setCode}
        />
        <Button
          variant="secondary"
          title={t('clubs.invite.join')}
          loading={redeem.isPending}
          onPress={() => {
            if (!isInviteCode(code)) return setMessage(t('clubs.invite.invalid'));
            redeem.mutate(code.trim(), {
              onSuccess: (grant) => {
                setCode('');
                setMessage(t('clubs.invite.joined', { club: grant.club.name }));
              },
              onError: (error) =>
                setMessage(
                  /** @type {any} */ (error)?.code === 'FORBIDDEN'
                    ? t('clubs.invite.notAllowed')
                    : t('clubs.invite.invalid'),
                ),
            });
          }}
        />
        {message ? <Text muted>{message}</Text> : null}
      </View>
    </Card>
  );
}

/**
 * Phase 26 (stage D): the club directory of my college — "Your clubs" first, then every club
 * of my campus (or all campuses), with category chips, search, sort and a Recruiting filter.
 */
export function ClubDirectory() {
  const router = useRouter();
  const { space } = useTheme();
  const categories = useClubCategories();
  const [q, setQ] = useState('');
  const [category, setCategory] = useState(/** @type {string | null} */ (null));
  const [sort, setSort] = useState(/** @type {(typeof CLUB_SORTS)[number]} */ ('popular'));
  const [recruiting, setRecruiting] = useState(false);
  const [allCampuses, setAllCampuses] = useState(false);
  const yours = useFollowedClubs();
  const list = useClubDirectory({
    q,
    category,
    sort,
    recruiting,
    campus: allCampuses ? 'all' : 'mine',
  });
  const followed = /** @type {any[]} */ (yours.data ?? []);

  return (
    <View style={{ gap: space[3] }}>
      {followed.length > 0 ? (
        <View style={{ gap: space[2] }}>
          <Text variant="h2">{t('clubs.dir.yours')}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            {followed.map((c) => (
              <Pressable
                key={c.clubId}
                accessibilityRole="link"
                accessibilityLabel={c.name}
                onPress={() => router.push(`/clubs/${c.clubId}`)}
                style={{ alignItems: 'center', width: 88, marginRight: space[2] }}
              >
                <ClubLogo club={c} />
                <Text numberOfLines={1}>{c.name}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}
      <Input label={t('clubs.dir.search')} value={q} maxLength={80} onChangeText={setQ} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <Choice
          label={t('clubs.dir.allCategories')}
          selected={category === null}
          onPress={() => setCategory(null)}
        />
        {categories.map(([value, labelKey]) => (
          <Choice
            key={value}
            label={t(labelKey)}
            selected={category === value}
            onPress={() => setCategory(category === value ? null : value)}
          />
        ))}
      </ScrollView>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {CLUB_SORTS.map((s) => (
          <Choice
            key={s}
            label={t(SORT_KEYS.get(s) ?? 'clubs.dir.sort.popular')}
            selected={sort === s}
            onPress={() => setSort(s)}
          />
        ))}
        <Choice
          kind="checkbox"
          label={t('clubs.dir.recruiting')}
          selected={recruiting}
          onPress={() => setRecruiting(!recruiting)}
        />
        <Choice
          kind="checkbox"
          label={t('clubs.dir.allCampuses')}
          selected={allCampuses}
          onPress={() => setAllCampuses(!allCampuses)}
        />
      </View>
      {list.isPending ? <Skeleton height={160} /> : null}
      {list.isError ? (
        <EmptyState
          title={t('common.error')}
          action={
            <Button
              variant="secondary"
              title={t('common.retry')}
              onPress={() => void list.refetch()}
            />
          }
        />
      ) : null}
      {list.isSuccess && list.clubs.length === 0 ? (
        <EmptyState title={t('clubs.dir.empty')} />
      ) : null}
      {list.clubs.map((c) => (
        <ClubCard key={c.clubId} club={c} />
      ))}
      {list.hasNextPage ? (
        <Button
          variant="secondary"
          title={t('college.hub.loadMore')}
          onPress={() => void list.fetchNextPage()}
        />
      ) : null}
      <InviteForm />
    </View>
  );
}
