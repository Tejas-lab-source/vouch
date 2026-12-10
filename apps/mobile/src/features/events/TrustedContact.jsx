// @ts-check
import {
  TRUSTED_CONTACT_LIMITS,
  trustedContactProblem,
  useUpdateEventSettings,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Input, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { View } from 'react-native';

/**
 * Settings → Events: the optional trusted contact (Phase 23 follow-up). Shown only to its owner;
 * the server keeps it sealed, never contacts the person, and deletes it with the account.
 * @param {{ value: { name: string, contact: string } | null }} props
 */
export function TrustedContact({ value }) {
  const { space } = useTheme();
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

  const submit = () => {
    const key = trustedContactProblem({ name, contact });
    if (key) {
      setProblem(t(key));
      return;
    }
    save({ name: name.trim(), contact: contact.trim() }, 'saved');
  };

  return (
    <View style={{ gap: space[2] }}>
      <Text variant="label">{t('events.settings.trusted.title')}</Text>
      <Text muted>{t('events.settings.trusted.body')}</Text>
      {editing ? (
        <View>
          <Input
            label={t('events.settings.trusted.name')}
            value={name}
            maxLength={TRUSTED_CONTACT_LIMITS.name}
            autoComplete="off"
            onChangeText={setName}
          />
          <Input
            label={t('events.settings.trusted.contact')}
            value={contact}
            maxLength={TRUSTED_CONTACT_LIMITS.contact}
            autoComplete="off"
            autoCapitalize="none"
            keyboardType="email-address"
            onChangeText={setContact}
          />
          {problem ? <Text accessibilityRole="alert">{problem}</Text> : null}
          <Button
            title={t('events.settings.trusted.save')}
            loading={update.isPending}
            onPress={submit}
          />
          <Button
            title={t('events.settings.trusted.cancel')}
            variant="ghost"
            onPress={() => setEditing(false)}
          />
        </View>
      ) : (
        <View style={{ gap: space[2] }}>
          <Text>
            {value ? `${value.name} · ${value.contact}` : t('events.settings.trusted.none')}
          </Text>
          <Button
            title={t(value ? 'events.settings.trusted.edit' : 'events.settings.trusted.add')}
            variant="secondary"
            onPress={start}
          />
          {value ? (
            <Button
              title={t('events.settings.trusted.remove')}
              variant="ghost"
              disabled={update.isPending}
              onPress={() => save(null, 'removed')}
            />
          ) : null}
          {problem ? <Text accessibilityRole="alert">{problem}</Text> : null}
        </View>
      )}
      {notice ? <Text accessibilityLiveRegion="polite">{notice}</Text> : null}
    </View>
  );
}
