// @ts-check
import {
  useClubFeedEnabled,
  useClubPostActions,
  useMyClubAccess,
  useMyClubPosts,
  usePostImageUpload,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import {
  Button,
  Card,
  EmptyState,
  Input,
  Skeleton,
  StatusBadge,
  Text,
  Toast,
  useTheme,
} from '@vouch/ui-native';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { Choice } from '../../shared/ui/Choice.jsx';

const STATUS = /** @type {const} */ ({
  processing: ['pending', 'clubPost.status.processing'],
  in_review: ['pending', 'clubPost.status.inReview'],
  published: ['approved', 'clubPost.status.published'],
  held: ['pending', 'clubPost.status.held'],
  rejected: ['rejected', 'clubPost.status.rejected'],
  hidden: ['rejected', 'clubPost.status.hidden'],
});

/**
 * A date and time typed as "YYYY-MM-DD HH:MM" (local time), as an ISO timestamp, or null.
 * @param {string} value
 */
export function parseLocal(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Poster tools (Phase 15B): the composer and the club's posts. @param {{ clubId: string }} props */
export function ClubPostingScreen({ clubId }) {
  const { colors, space } = useTheme();
  const enabled = useClubFeedEnabled();
  const access = useMyClubAccess();
  const posts = useMyClubPosts(clubId);
  const { create, remove } = useClubPostActions(clubId);
  const upload = usePostImageUpload(clubId);
  const [kind, setKind] = useState(/** @type {'event' | 'update'} */ ('update'));
  const [body, setBody] = useState('');
  const [title, setTitle] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [venue, setVenue] = useState('');
  const [registrationUrl, setRegistrationUrl] = useState('');
  const [audience, setAudience] = useState(/** @type {'all' | 'college'} */ ('all'));
  const [images, setImages] = useState(/** @type {string[]} */ ([]));
  const [message, setMessage] = useState(
    /** @type {{ text: string, tone: 'success' | 'error' } | null} */ (null),
  );
  if (!enabled) return <EmptyState title={t('feed.notFound')} />;
  if (access.isLoading) return <Skeleton height={200} />;
  const grant = access.data?.grants.find((/** @type {any} */ g) => g.club.clubId === clubId);
  if (!grant) return <EmptyState title={t('clubPost.noAccess')} />;

  async function addPhotos() {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: 6 - images.length,
      exif: false,
      quality: 1,
    });
    if (result.canceled) return;
    for (const asset of result.assets.slice(0, 6 - images.length)) {
      try {
        const id = await upload.mutateAsync({ file: asset });
        setImages((list) => [...list, id]);
      } catch {
        setMessage({ text: t('common.error'), tone: 'error' });
      }
    }
  }

  async function submit() {
    setMessage(null);
    const start = kind === 'event' ? parseLocal(startsAt) : null;
    try {
      const result = await create.mutateAsync(
        /** @type {any} */ ({
          kind,
          body,
          audience,
          imageUploadIds: images,
          ...(kind === 'event'
            ? {
                event: {
                  title,
                  startsAt: start,
                  ...(venue ? { venue } : {}),
                  ...(registrationUrl ? { registrationUrl } : {}),
                },
              }
            : {}),
        }),
      );
      setMessage({
        text: result.status === 'published' ? t('clubPost.posted') : t('clubPost.sentForReview'),
        tone: 'success',
      });
      setBody('');
      setImages([]);
    } catch (err) {
      setMessage({ text: /** @type {any} */ (err)?.message ?? t('common.error'), tone: 'error' });
    }
  }

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={{ padding: space[4], gap: space[4] }}
    >
      <Text variant="h1">{t('clubPost.title', { club: grant.club.name })}</Text>
      <Card>
        <View style={{ gap: space[2] }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            <Choice
              label={t('clubPost.kind.update')}
              selected={kind === 'update'}
              onPress={() => setKind('update')}
            />
            <Choice
              label={t('clubPost.kind.event')}
              selected={kind === 'event'}
              onPress={() => setKind('event')}
            />
          </View>
          {kind === 'event' ? (
            <>
              <Input
                label={t('clubPost.event.title')}
                value={title}
                onChangeText={setTitle}
                maxLength={120}
              />
              <Input
                label={t('clubPost.event.startsAt')}
                hint="YYYY-MM-DD HH:MM"
                value={startsAt}
                onChangeText={setStartsAt}
              />
              <Input
                label={t('clubPost.event.venue')}
                value={venue}
                onChangeText={setVenue}
                maxLength={160}
              />
              <Input
                label={t('clubPost.event.registration')}
                hint={t('clubAccess.form.linkHint')}
                value={registrationUrl}
                onChangeText={setRegistrationUrl}
                autoCapitalize="none"
                keyboardType="url"
              />
            </>
          ) : null}
          <Input
            label={t('clubPost.body')}
            hint={t('clubPost.bodyHint')}
            value={body}
            onChangeText={setBody}
            maxLength={2000}
            multiline
          />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            <Choice
              label={t('clubPost.audience.all')}
              selected={audience === 'all'}
              onPress={() => setAudience('all')}
            />
            <Choice
              label={t('clubPost.audience.college')}
              selected={audience === 'college'}
              onPress={() => setAudience('college')}
            />
          </View>
          <Text muted>
            {t('clubPost.photos')}: {images.length}
          </Text>
          {images.length < 6 ? (
            <Button
              variant="secondary"
              title={t('clubPost.addPhoto')}
              loading={upload.isPending}
              onPress={() => void addPhotos()}
            />
          ) : null}
          {message ? <Toast message={message.text} tone={message.tone} /> : null}
          <Button
            title={t('clubPost.publish')}
            loading={create.isPending}
            onPress={() => void submit()}
          />
        </View>
      </Card>
      <Card>
        <Text variant="h2">{t('clubPost.yourPosts')}</Text>
        {posts.posts.map((/** @type {any} */ post) => {
          const [tone, key] = STATUS[/** @type {keyof typeof STATUS} */ (post.status)];
          return (
            <View key={post.postId} style={{ gap: space[1], marginTop: space[3] }}>
              <Text weight={600}>{post.event?.title ?? post.body.slice(0, 60)}</Text>
              <StatusBadge status={tone}>{t(key)}</StatusBadge>
              {post.reviewReason ? (
                <Text muted>{t('clubPost.staffNote', { reason: post.reviewReason })}</Text>
              ) : null}
              <Button
                compact
                variant="ghost"
                title={t('clubPost.delete')}
                onPress={() =>
                  Alert.alert(t('clubPost.delete'), t('clubPost.deleteConfirm'), [
                    { text: t('common.cancel'), style: 'cancel' },
                    {
                      text: t('clubPost.delete'),
                      style: 'destructive',
                      onPress: () => remove.mutate(post.postId),
                    },
                  ])
                }
              />
            </View>
          );
        })}
      </Card>
    </ScrollView>
  );
}
