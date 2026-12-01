// @ts-check
import { adminCreatePost } from '@vouch/api-client';
import { t } from '@vouch/i18n';
import { Button, Input, Toast } from '@vouch/ui-web';
import { useState } from 'react';

/**
 * Post as Vouch (admins, Phase 15B): an update or an event from the official Vouch club, or as
 * a club (its id). Published at once and audited; the feed's link rules still apply.
 * @param {{ client: import('@vouch/api-client').ApiClient, onDone: () => void }} props
 */
export function PostAsVouch({ client, onDone }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState(/** @type {'update' | 'event'} */ ('update'));
  const [clubId, setClubId] = useState('');
  const [body, setBody] = useState('');
  const [title, setTitle] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(
    /** @type {{ text: string, tone: 'success' | 'error' } | null} */ (null),
  );
  if (!open) {
    return (
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {t('admin.clubs.postAsVouch')}
      </Button>
    );
  }
  /** @param {import('react').FormEvent} event */
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await adminCreatePost(client, {
        body: /** @type {any} */ ({
          ...(clubId.trim() ? { clubId: clubId.trim() } : {}),
          kind,
          body,
          ...(kind === 'event'
            ? { event: { title, startsAt: new Date(startsAt).toISOString() } }
            : {}),
        }),
      });
      setMessage({ text: t('admin.clubs.posted'), tone: 'success' });
      setBody('');
      onDone();
    } catch (err) {
      setMessage({ text: /** @type {any} */ (err)?.message ?? t('common.error'), tone: 'error' });
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="a-form"
      onSubmit={(e) => void submit(e)}
      aria-label={t('admin.clubs.postAsVouch')}
    >
      <fieldset>
        <legend>{t('clubPost.kind')}</legend>
        {
          /** @type {const} */ (['update', 'event']).map((k) => (
            <label key={k}>
              <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} />
              {t(k === 'event' ? 'clubPost.kind.event' : 'clubPost.kind.update')}
            </label>
          ))
        }
      </fieldset>
      <Input
        label={t('admin.clubs.asClub')}
        value={clubId}
        onChange={(e) => setClubId(e.target.value)}
      />
      {kind === 'event' ? (
        <>
          <Input
            label={t('clubPost.event.title')}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
          <Input
            label={t('clubPost.event.startsAt')}
            type="datetime-local"
            value={startsAt}
            onChange={(e) => setStartsAt(e.target.value)}
            required
          />
        </>
      ) : null}
      <label className="v-field">
        <span className="v-field__label">{t('clubPost.body')}</span>
        <textarea
          className="a-textarea"
          required
          maxLength={2000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
      </label>
      {message ? <Toast message={message.text} tone={message.tone} /> : null}
      <Button type="submit" loading={busy}>
        {t('clubPost.publish')}
      </Button>
    </form>
  );
}
