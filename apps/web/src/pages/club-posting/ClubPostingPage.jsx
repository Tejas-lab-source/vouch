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
  IconButton,
  ImagePlus,
  Input,
  Skeleton,
  StatusBadge,
  Toast,
  Trash2,
  X,
} from '@vouch/ui-web';
import { useState } from 'react';
import { useParams } from 'react-router';

const STATUS = /** @type {const} */ ({
  processing: ['pending', 'clubPost.status.processing'],
  in_review: ['pending', 'clubPost.status.inReview'],
  published: ['approved', 'clubPost.status.published'],
  held: ['pending', 'clubPost.status.held'],
  rejected: ['rejected', 'clubPost.status.rejected'],
  hidden: ['rejected', 'clubPost.status.hidden'],
});

/** A datetime-local value as an ISO timestamp. @param {string} local */
const iso = (local) => new Date(local).toISOString();
/** An ISO timestamp as a datetime-local value. @param {string | null | undefined} value */
const local = (value) => {
  if (!value) return '';
  const d = new Date(value);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

/**
 * Poster tools (Phase 15B, ADR 0044): the composer and the club's posts with their status and
 * the team's reasons. Co-posters see the club's posts, never each other (D7).
 */
export function ClubPostingPage() {
  const { clubId = '' } = useParams();
  const enabled = useClubFeedEnabled();
  const access = useMyClubAccess();
  const posts = useMyClubPosts(clubId);
  const [editing, setEditing] = useState(/** @type {any} */ (null));
  if (!enabled) return <EmptyState title={t('feed.notFound')} />;
  if (access.isLoading) return <Skeleton height={200} />;
  const grant = access.data?.grants.find((/** @type {any} */ g) => g.club.clubId === clubId);
  if (!grant) return <EmptyState title={t('clubPost.noAccess')} />;

  return (
    <div className="w-page w-page--narrow w-stack">
      <h1 className="w-title">{t('clubPost.title', { club: grant.club.name })}</h1>
      <Composer
        key={editing?.postId ?? 'new'}
        clubId={clubId}
        editing={editing}
        onDone={() => setEditing(null)}
      />
      <Card as="section" aria-labelledby="cp-posts">
        <h2 id="cp-posts" className="w-subtitle">
          {t('clubPost.yourPosts')}
        </h2>
        {posts.isLoading ? <Skeleton height={64} /> : null}
        <ul className="w-list">
          {posts.posts.map((post) => (
            <MyPostRow
              key={post.postId}
              clubId={clubId}
              post={post}
              onEdit={() => setEditing(post)}
            />
          ))}
        </ul>
      </Card>
    </div>
  );
}

/** @param {{ clubId: string, post: any, onEdit: () => void }} props */
function MyPostRow({ clubId, post, onEdit }) {
  const { remove } = useClubPostActions(clubId);
  const [tone, key] = STATUS[/** @type {keyof typeof STATUS} */ (post.status)];
  return (
    <li className="w-list__row w-mypost">
      <div>
        <strong>{post.event?.title ?? post.body.slice(0, 60)}</strong>
        <StatusBadge status={tone}>{t(key)}</StatusBadge>
        {post.reviewReason ? (
          <p className="w-muted">{t('clubPost.staffNote', { reason: post.reviewReason })}</p>
        ) : null}
      </div>
      <span className="w-row">
        {post.editable ? (
          <Button variant="ghost" onClick={onEdit}>
            {t('clubPost.edit')}
          </Button>
        ) : null}
        <IconButton
          icon={Trash2}
          label={t('clubPost.delete')}
          variant="ghost"
          onClick={() => {
            if (globalThis.confirm(t('clubPost.deleteConfirm'))) remove.mutate(post.postId);
          }}
        />
      </span>
    </li>
  );
}

/** @param {{ clubId: string, editing: any, onDone: () => void }} props */
function Composer({ clubId, editing, onDone }) {
  const { create, update } = useClubPostActions(clubId);
  const upload = usePostImageUpload(clubId);
  const [kind, setKind] = useState(/** @type {'event' | 'update'} */ (editing?.kind ?? 'update'));
  const [body, setBody] = useState(editing?.body ?? '');
  const [title, setTitle] = useState(editing?.event?.title ?? '');
  const [startsAt, setStartsAt] = useState(local(editing?.event?.startsAt));
  const [endsAt, setEndsAt] = useState(local(editing?.event?.endsAt));
  const [venue, setVenue] = useState(editing?.event?.venue ?? '');
  const [city, setCity] = useState(editing?.event?.city ?? '');
  const [registrationUrl, setRegistrationUrl] = useState(editing?.event?.registration?.url ?? '');
  const [audience, setAudience] = useState(
    /** @type {'all' | 'college'} */ (editing?.audience ?? 'all'),
  );
  const [images, setImages] = useState(/** @type {{ uploadId: string, name: string }[]} */ ([]));
  const [message, setMessage] = useState(
    /** @type {{ text: string, tone: 'success' | 'error' } | null} */ (null),
  );
  const busy = create.isPending || update.isPending || upload.isPending;

  /** @param {FileList | null} files */
  async function addPhotos(files) {
    for (const file of [...(files ?? [])].slice(0, 6 - images.length)) {
      try {
        const uploadId = await upload.mutateAsync({ file });
        setImages((list) => [...list, { uploadId, name: file.name }]);
      } catch {
        setMessage({ text: t('common.error'), tone: 'error' });
      }
    }
  }

  /** @param {import('react').FormEvent} event */
  async function submit(event) {
    event.preventDefault();
    setMessage(null);
    const eventFields =
      kind === 'event'
        ? {
            event: {
              title,
              startsAt: iso(startsAt),
              ...(endsAt ? { endsAt: iso(endsAt) } : {}),
              ...(venue ? { venue } : {}),
              ...(city ? { city } : {}),
              ...(registrationUrl ? { registrationUrl } : {}),
            },
          }
        : {};
    try {
      const result = editing
        ? await update.mutateAsync({
            postId: editing.postId,
            body: /** @type {any} */ ({
              body,
              audience,
              ...eventFields,
              ...(images.length ? { imageUploadIds: images.map((i) => i.uploadId) } : {}),
            }),
          })
        : await create.mutateAsync(
            /** @type {any} */ ({
              kind,
              body,
              audience,
              imageUploadIds: images.map((i) => i.uploadId),
              ...eventFields,
            }),
          );
      setMessage({
        text: result.status === 'published' ? t('clubPost.posted') : t('clubPost.sentForReview'),
        tone: 'success',
      });
      setBody('');
      setImages([]);
      onDone();
    } catch (err) {
      setMessage({ text: /** @type {any} */ (err)?.message ?? t('common.error'), tone: 'error' });
    }
  }

  return (
    <Card as="section">
      <form className="w-stack" onSubmit={(e) => void submit(e)}>
        {editing ? null : (
          <fieldset className="w-fieldset">
            <legend>{t('clubPost.kind')}</legend>
            {
              /** @type {const} */ (['update', 'event']).map((k) => (
                <label key={k} className="w-check">
                  <input
                    type="radio"
                    name="kind"
                    checked={kind === k}
                    onChange={() => setKind(k)}
                  />
                  {t(k === 'event' ? 'clubPost.kind.event' : 'clubPost.kind.update')}
                </label>
              ))
            }
          </fieldset>
        )}
        {kind === 'event' ? (
          <>
            <Input
              label={t('clubPost.event.title')}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              minLength={2}
              maxLength={120}
            />
            <Input
              label={t('clubPost.event.startsAt')}
              type="datetime-local"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
              required
            />
            <Input
              label={t('clubPost.event.endsAt')}
              type="datetime-local"
              value={endsAt}
              onChange={(e) => setEndsAt(e.target.value)}
            />
            <Input
              label={t('clubPost.event.venue')}
              value={venue}
              onChange={(e) => setVenue(e.target.value)}
              maxLength={160}
            />
            <Input
              label={t('clubPost.event.city')}
              value={city}
              onChange={(e) => setCity(e.target.value)}
              maxLength={80}
            />
            <Input
              label={t('clubPost.event.registration')}
              hint={t('clubAccess.form.linkHint')}
              type="url"
              pattern="https://.+"
              value={registrationUrl}
              onChange={(e) => setRegistrationUrl(e.target.value)}
            />
          </>
        ) : null}
        <label className="v-field">
          <span className="v-field__label">{t('clubPost.body')}</span>
          <textarea
            className="w-textarea"
            required
            maxLength={2000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
          <span className="v-field__hint">{t('clubPost.bodyHint')}</span>
        </label>
        <fieldset className="w-fieldset">
          <legend>{t('clubPost.audience')}</legend>
          {
            /** @type {const} */ (['all', 'college']).map((a) => (
              <label key={a} className="w-check">
                <input
                  type="radio"
                  name="audience"
                  checked={audience === a}
                  onChange={() => setAudience(a)}
                />
                {t(a === 'all' ? 'clubPost.audience.all' : 'clubPost.audience.college')}
              </label>
            ))
          }
        </fieldset>
        <fieldset className="w-fieldset">
          <legend>{t('clubPost.photos')}</legend>
          <ul className="w-row">
            {images.map((image, i) => (
              <li key={image.uploadId} className="w-chip-file">
                {image.name}
                <IconButton
                  icon={X}
                  label={t('clubPost.removePhoto', { n: i + 1 })}
                  variant="ghost"
                  onClick={() =>
                    setImages((list) => list.filter((x) => x.uploadId !== image.uploadId))
                  }
                />
              </li>
            ))}
          </ul>
          {images.length < 6 ? (
            <label className="v-button v-button--secondary">
              <ImagePlus size={18} aria-hidden="true" /> {t('clubPost.addPhoto')}
              <input
                className="v-visually-hidden"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                onChange={(e) => void addPhotos(e.target.files)}
              />
            </label>
          ) : null}
        </fieldset>
        {message ? <Toast message={message.text} tone={message.tone} /> : null}
        <span className="w-row">
          <Button type="submit" loading={busy}>
            {editing ? t('clubPost.saveEdit') : t('clubPost.publish')}
          </Button>
          {editing ? (
            <Button variant="ghost" onClick={onDone}>
              {t('clubPost.cancelEdit')}
            </Button>
          ) : null}
        </span>
      </form>
    </Card>
  );
}
