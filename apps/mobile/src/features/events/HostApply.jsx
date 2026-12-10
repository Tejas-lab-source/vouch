// @ts-check
import {
  codeKey,
  useApplyAsHost,
  useEventHost,
  useEventsConfig,
  useEventUpload,
} from '@vouch/features-core';
import { t, tx } from '@vouch/i18n';
import { Button, Input, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { View } from 'react-native';
import { Choice } from '../../shared/ui/Choice.jsx';
import { pickImage } from './pick-image.js';

/**
 * Becoming a host: status, what is still missing, and the application (the agreement version is
 * sent with it). The agreement text is a draft pending lawyer review.
 * @param {{ onBack: () => void }} props
 */
export function HostApply({ onBack }) {
  const { space } = useTheme();
  const host = useEventHost();
  const config = useEventsConfig();
  const apply = useApplyAsHost();
  const [hostType, setHostType] = useState(
    /** @type {'student_host' | 'verified_organiser'} */ ('student_host'),
  );
  const [bio, setBio] = useState('');
  const [picked, setPicked] = useState(/** @type {string[]} */ ([]));
  const [org, setOrg] = useState({ name: '', contact: '', registration: '' });
  const [accepted, setAccepted] = useState(false);
  const upload = useEventUpload();
  const [doc, setDoc] = useState(/** @type {any} */ (null));
  const data = host.data;
  if (!data) return <Text>{t('events.loading')}</Text>;
  const app = data.application;
  const status = data.paused
    ? 'events.apply.paused'
    : data.isHost
      ? 'events.apply.approved'
      : app?.status === 'pending'
        ? 'events.apply.pending'
        : app?.status === 'declined'
          ? 'events.apply.declined'
          : app?.status === 'needs_info'
            ? 'events.apply.needsInfo'
            : null;
  const canApply =
    !data.isHost && !data.paused && app?.status !== 'pending' && data.eligibility.eligible;
  const categories = (config.data?.categories ?? []).filter((/** @type {any} */ c) => c.available);
  const ready =
    accepted &&
    bio.trim() &&
    picked.length > 0 &&
    (hostType === 'student_host' || (org.name.trim() && org.contact.trim()));
  const submit = async () => {
    // The document goes to private storage first; only its upload id travels with the form.
    let documentUploadId;
    if (hostType === 'verified_organiser' && doc) {
      try {
        documentUploadId = await upload.mutateAsync({ purpose: 'event_organiser_doc', file: doc });
      } catch {
        return;
      }
    }
    apply.mutate(
      /** @type {any} */ ({
        hostType,
        bio: bio.trim(),
        categories: picked,
        agreementVersion: data.agreementVersion,
        accepted: true,
        ...(hostType === 'verified_organiser'
          ? {
              organisation: {
                name: org.name.trim(),
                contact: org.contact.trim(),
                ...(org.registration.trim() ? { registration: org.registration.trim() } : {}),
                ...(documentUploadId ? { documentUploadId } : {}),
              },
            }
          : {}),
      }),
    );
  };
  return (
    <View style={{ gap: space[3] }}>
      <Text variant="h1">{t('events.apply.title')}</Text>
      <Text muted>{t('events.apply.intro')}</Text>
      {status ? <Text accessibilityRole="alert">{tx(status)}</Text> : null}
      {app?.decisionReason ? (
        <Text>{t('events.apply.reason', { reason: app.decisionReason })}</Text>
      ) : null}
      {data.isHost ? (
        <Text muted>
          {`${t('events.apply.hosted', { count: data.eventsHosted })}${data.onProbation ? ` · ${t('events.apply.probation')}` : ''}`}
        </Text>
      ) : null}
      {!data.eligibility.eligible && !data.isHost ? (
        <Text>
          {t('events.apply.missing', {
            items: data.eligibility.missing
              .map((/** @type {string} */ m) => tx(`events.apply.missing.${codeKey(m)}`))
              .join(', '),
          })}
        </Text>
      ) : null}
      {canApply ? (
        <View style={{ gap: space[3] }}>
          <Text variant="label">{t('events.apply.type')}</Text>
          <View>
            <Choice
              wide
              label={t('events.apply.typeStudent')}
              selected={hostType === 'student_host'}
              onPress={() => setHostType('student_host')}
            />
            <Choice
              wide
              label={t('events.apply.typeOrganiser')}
              selected={hostType === 'verified_organiser'}
              onPress={() => setHostType('verified_organiser')}
            />
          </View>
          <Input
            label={t('events.apply.bio')}
            value={bio}
            maxLength={500}
            multiline
            onChangeText={setBio}
          />
          <Text variant="label">{t('events.apply.categories')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {categories.map((/** @type {any} */ c) => (
              <Choice
                key={c.key}
                kind="checkbox"
                label={`${c.emoji} ${c.label}`}
                selected={picked.includes(c.key)}
                onPress={() =>
                  setPicked(
                    picked.includes(c.key) ? picked.filter((k) => k !== c.key) : [...picked, c.key],
                  )
                }
              />
            ))}
          </View>
          {hostType === 'verified_organiser' ? (
            <>
              <Input
                label={t('events.apply.orgName')}
                value={org.name}
                onChangeText={(v) => setOrg({ ...org, name: v })}
              />
              <Input
                label={t('events.apply.orgContact')}
                value={org.contact}
                onChangeText={(v) => setOrg({ ...org, contact: v })}
              />
              <Input
                label={t('events.apply.orgRegistration')}
                value={org.registration}
                onChangeText={(v) => setOrg({ ...org, registration: v })}
              />
              <Button
                variant="secondary"
                title={t('events.apply.doc')}
                onPress={() => void pickImage().then((file) => file && setDoc(file))}
              />
              {doc ? <Text>{t('events.apply.docChosen')}</Text> : null}
              <Text muted>{t('events.apply.docHelp')}</Text>
              {upload.isError ? (
                <Text accessibilityRole="alert">{t('events.apply.docFailed')}</Text>
              ) : null}
            </>
          ) : null}
          <Text muted>{t('events.apply.agreementDraft')}</Text>
          <Choice
            kind="checkbox"
            wide
            label={t('events.apply.agreement', { version: data.agreementVersion })}
            selected={accepted}
            onPress={() => setAccepted(!accepted)}
          />
          {apply.isError ? <Text accessibilityRole="alert">{t('events.apply.error')}</Text> : null}
          <Button
            title={t('events.apply.submit')}
            disabled={!ready}
            loading={apply.isPending || upload.isPending}
            onPress={() => void submit()}
          />
        </View>
      ) : null}
      <Button variant="secondary" title={t('events.back')} onPress={onBack} />
    </View>
  );
}
