// @ts-check
import {
  TRUSTED_CONTACT_LIMITS,
  trustedContactProblem,
  useUpdateEventSettings,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Input } from '@vouch/ui-web';
import { useState } from 'react';

/**
 * Settings → Events: the optional trusted contact (Phase 23 follow-up). Shown only to its owner;
 * the server keeps it sealed, never contacts the person, and deletes it with the account.
 * @param {{ value: { name: string, contact: string } | null }} props
 */
export function TrustedContact({ value }) {
  const update = useUpdateEventSettings();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(value?.name ?? '');
  const [contact, setContact] = useState(value?.contact ?? '');
  const [problem, setProblem] = useState(/** @type {string | null} */ (null));
  const [notice, setNotice] = useState(/** @type {string | null} */ (null));

  const start = () => {
    setName(value?.name ?? '');
    setContact(value?.contact ?? '');
    setProblem(null);
    setNotice(null);
    setEditing(true);
  };

  /** @param {{ name: string, contact: string } | null} next @param {'saved' | 'removed'} done */
  const save = (next, done) => {
    update.mutate(
      { trustedContact: next },
      {
        onSuccess: () => {
          setEditing(false);
          setNotice(
            t(
              done === 'saved'
                ? 'events.settings.trusted.saved'
                : 'events.settings.trusted.removed',
            ),
          );
        },
        onError: () => setProblem(t('events.settings.trusted.failed')),
      },
    );
  };

  /** @param {import('react').FormEvent} e */
  const submit = (e) => {
    e.preventDefault();
    const key = trustedContactProblem({ name, contact });
    if (key) {
      setProblem(t(key));
      return;
    }
    save({ name: name.trim(), contact: contact.trim() }, 'saved');
  };

  return (
    <div className="w-stack" aria-labelledby="s-events-trusted">
      <h3 id="s-events-trusted" className="w-subtitle">
        {t('events.settings.trusted.title')}
      </h3>
      <p className="w-muted">{t('events.settings.trusted.body')}</p>
      {editing ? (
        <form className="w-stack" onSubmit={submit} noValidate>
          <Input
            label={t('events.settings.trusted.name')}
            value={name}
            maxLength={TRUSTED_CONTACT_LIMITS.name}
            autoComplete="off"
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            label={t('events.settings.trusted.contact')}
            value={contact}
            maxLength={TRUSTED_CONTACT_LIMITS.contact}
            autoComplete="off"
            inputMode="email"
            onChange={(e) => setContact(e.target.value)}
          />
          {problem ? <p role="alert">{problem}</p> : null}
          <div className="w-row">
            <Button type="submit" disabled={update.isPending}>
              {t('events.settings.trusted.save')}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
              {t('events.settings.trusted.cancel')}
            </Button>
          </div>
        </form>
      ) : (
        <>
          {value ? (
            <p>
              <strong>{value.name}</strong> · {value.contact}
            </p>
          ) : (
            <p className="w-muted">{t('events.settings.trusted.none')}</p>
          )}
          <div className="w-row">
            <Button type="button" variant="secondary" onClick={start}>
              {t(value ? 'events.settings.trusted.edit' : 'events.settings.trusted.add')}
            </Button>
            {value ? (
              <Button
                type="button"
                variant="ghost"
                disabled={update.isPending}
                onClick={() => save(null, 'removed')}
              >
                {t('events.settings.trusted.remove')}
              </Button>
            ) : null}
          </div>
          {problem ? <p role="alert">{problem}</p> : null}
        </>
      )}
      {notice ? <p role="status">{notice}</p> : null}
    </div>
  );
}
