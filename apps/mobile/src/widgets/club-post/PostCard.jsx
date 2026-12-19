// @ts-check
import { clubPlaceholderLogo } from '@vouch/domain';
import { eventWhen, postShareUrl, useInterest, useMuteClub } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import {
  Badge,
  Bell,
  Button,
  Card,
  ImageGrid,
  SendHorizontal,
  Sheet,
  Text,
  Toast,
  useTheme,
} from '@vouch/ui-native';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Image, Linking, Share, View } from 'react-native';
import { ReportContentSheet } from '../../features/content-report/ReportContentSheet.jsx';
import { WEB_URL } from '../../shared/config/index.js';

/**
 * The club's logo or, without one, its generated placeholder (Phase 26 follow-up): up to two
 * initials on its category's night-theme colour. @param {{ club: any }} props
 */
export function ClubLogo({ club }) {
  const { colors, radius } = useTheme();
  if (club.logo) {
    return (
      <Image
        source={{ uri: club.logo.w400 }}
        accessibilityIgnoresInvertColors
        accessibilityLabel={club.name}
        style={{ width: 40, height: 40, borderRadius: radius.input }}
      />
    );
  }
  const placeholder = clubPlaceholderLogo(club);
  const palette = new Map(Object.entries(colors));
  return (
    <View
      accessibilityElementsHidden
      testID="club-logo-placeholder"
      style={{
        width: 40,
        height: 40,
        borderRadius: radius.input,
        backgroundColor: palette.get(placeholder.background) ?? colors.secondary,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text weight={700} color={palette.get(placeholder.foreground) ?? colors.onSecondary}>
        {placeholder.initials}
      </Text>
    </View>
  );
}

/** A link with its domain shown (owner rule). @param {{ link: { url: string, host: string }, label?: string }} props */
export function ShownLink({ link, label }) {
  const { colors } = useTheme();
  return (
    <Text
      accessibilityRole="link"
      color={colors.primaryText}
      onPress={() => void Linking.openURL(link.url)}
    >
      {label ?? link.url} <Text muted>({link.host})</Text>
    </Text>
  );
}

/**
 * One club post: the club, never a person; no comments or messages. Interested/Save, Share,
 * Hide this club, Report.
 * @param {{ post: any, showClub?: boolean }} props
 */
export function PostCard({ post, showClub = true }) {
  const { space } = useTheme();
  const router = useRouter();
  const interest = useInterest();
  const mute = useMuteClub();
  const [menu, setMenu] = useState(false);
  const [report, setReport] = useState(/** @type {null | 'post' | 'club'} */ (null));
  const [notice, setNotice] = useState(/** @type {string | null} */ (null));
  const club = post.club;
  const event = post.event;
  const images = post.images.map((/** @type {any} */ image, /** @type {number} */ i) => ({
    src400: image.w400,
    src1080: image.w1080,
    alt: t('feed.photo', { n: i + 1, total: post.images.length, club: club.name }),
  }));
  return (
    <Card>
      <View style={{ gap: space[3] }}>
        {showClub ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
            <ClubLogo club={club} />
            <View style={{ flex: 1 }}>
              <Text
                weight={600}
                accessibilityRole="link"
                onPress={() => router.push(`/clubs/${club.clubId}`)}
              >
                {club.name}
              </Text>
              <Text variant="caption" muted>
                {club.collegeName ?? 'Vouch'}
                {post.audience === 'college' && club.collegeName
                  ? ` · ${t('feed.collegeOnly', { college: club.collegeName })}`
                  : ''}
              </Text>
            </View>
            {club.official ? <Badge tone="accent">{t('feed.official')}</Badge> : null}
            {post.pinned ? <Badge>{t('feed.pinned')}</Badge> : null}
          </View>
        ) : null}
        {event ? (
          <View style={{ gap: space[1] }}>
            <Text variant="h2">{event.title}</Text>
            {post.ended ? <Badge>{t('feed.ended')}</Badge> : null}
            <Text>{eventWhen(event)}</Text>
            {event.venue || event.city ? (
              <Text muted>{[event.venue, event.city].filter(Boolean).join(', ')}</Text>
            ) : null}
            {event.registration ? (
              <>
                <ShownLink link={event.registration} label={t('feed.event.register')} />
                <Text variant="caption" muted>
                  {t('feed.event.linkNotice', { host: event.registration.host })}
                </Text>
              </>
            ) : null}
          </View>
        ) : null}
        <Text>{post.body}</Text>
        {post.links.map((/** @type {any} */ link) => (
          <ShownLink key={link.url} link={link} />
        ))}
        {images.length > 0 ? <ImageGrid images={images} /> : null}
        <View
          style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] }}
        >
          <Button
            compact
            icon={Bell}
            variant={post.interested ? 'primary' : 'secondary'}
            title={
              post.kind === 'event'
                ? t('feed.interested')
                : post.interested
                  ? t('feed.savedLabel')
                  : t('feed.save')
            }
            onPress={() => interest.mutate({ postId: post.postId, interested: !post.interested })}
          />
          {post.interestCount > 0 ? (
            <Text variant="caption" muted>
              {t('feed.interestedCount', { count: post.interestCount })}
            </Text>
          ) : null}
          <Button
            compact
            icon={SendHorizontal}
            variant="ghost"
            title={t('feed.share')}
            onPress={() =>
              void Share.share({
                message: postShareUrl(WEB_URL, post.postId),
                url: postShareUrl(WEB_URL, post.postId),
              }).catch(() => {})
            }
          />
          <Button
            compact
            variant="ghost"
            title="•••"
            accessibilityLabel={t('feed.more.actions')}
            onPress={() => setMenu(true)}
          />
          {post.editedAt ? (
            <Text variant="caption" muted>
              {t('feed.edited')}
            </Text>
          ) : null}
        </View>
        {notice ? <Toast message={notice} onDismiss={() => setNotice(null)} /> : null}
      </View>
      <Sheet open={menu} onClose={() => setMenu(false)} title={club.name}>
        <Button
          variant="ghost"
          title={t('feed.openClub')}
          onPress={() => {
            setMenu(false);
            router.push(`/clubs/${club.clubId}`);
          }}
        />
        {club.official ? null : (
          <Button
            variant="ghost"
            title={t('feed.hideClub')}
            onPress={() => {
              mute.mutate({ clubId: club.clubId, muted: true });
              setMenu(false);
              setNotice(t('feed.hidden', { club: club.name }));
            }}
          />
        )}
        <Button
          variant="ghost"
          title={t('feed.reportPost')}
          onPress={() => {
            setMenu(false);
            setReport('post');
          }}
        />
        {club.official ? null : (
          <Button
            variant="ghost"
            title={t('feed.reportClub')}
            onPress={() => {
              setMenu(false);
              setReport('club');
            }}
          />
        )}
      </Sheet>
      {report ? (
        <ReportContentSheet
          open
          onClose={() => setReport(null)}
          targetType={report}
          targetId={report === 'post' ? post.postId : club.clubId}
        />
      ) : null}
    </Card>
  );
}
