// @ts-check
import {
  claimReady,
  useClubAccessUpload,
  useMyClubAccess,
  useRequestClubAccess,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Card, Input, Text, icons, useTheme } from '@vouch/ui-native';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { View } from 'react-native';
import { captchaToken } from '../../shared/lib/captcha.js';

async function pickImage() {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    exif: false,
    quality: 1,
  });
  return result.canceled ? null : (result.assets[0] ?? null);
}

/**
 * Phase 26 (stage E): claim an unclaimed club page. A proof photo is required, a short note and
 * the club's link are optional; staff check it, then the club is active and I am its admin.
 * @param {{ club: { clubId: string, name: string } }} props
 */
export function ClaimClubForm({ club }) {
  const { space } = useTheme();
  const access = useMyClubAccess();
  const request = useRequestClubAccess();
  const upload = useClubAccessUpload();
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState('');
  const [note, setNote] = useState('');
  const [link, setLink] = useState('');
  const [coordinatorName, setCoordinatorName] = useState('');
  const [coordinatorEmail, setCoordinatorEmail] = useState('');
  const [proof, setProof] = useState(/** @type {any} */ (null));
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const pending = (access.data?.requests ?? []).some(
    (/** @type {any} */ r) => r.status === 'pending',
  );

  if (request.isSuccess) return <Text muted>{t('clubs.claim.sent')}</Text>;
  if (pending) return <Text muted>{t('clubs.claim.pending')}</Text>;
  if (!open) {
    return (
      <Button variant="secondary" title={t('clubs.claim.button')} onPress={() => setOpen(true)} />
    );
  }
  const ready = claimReady({
    proofUploadId: proof ? 'chosen' : null,
    roleInClub: role,
    coordinatorName,
    coordinatorEmail,
  });

  async function submit() {
    setError(null);
    if (!proof || !access.data) return;
    try {
      const proofUploadId = await upload.mutateAsync({ purpose: 'club_proof', file: proof });
      await request.mutateAsync(
        /** @type {any} */ ({
          clubId: club.clubId,
          roleInClub: role.trim(),
          ...(note.trim() ? { note: note.trim() } : {}),
          ...(link.trim() ? { clubLink: link.trim() } : {}),
          coordinatorName: coordinatorName.trim(),
          coordinatorEmail: coordinatorEmail.trim(),
          proofUploadId,
          guidelinesVersion: access.data.guidelinesVersion,
          turnstileToken: await captchaToken(),
        }),
      );
    } catch (err) {
      const reason = /** @type {any} */ (err)?.details?.reason;
      setError(
        reason === 'other_campus'
          ? t('clubs.claim.otherCampus')
          : (/** @type {any} */ (err)?.message ?? t('common.error')),
      );
    }
  }

  return (
    <Card>
      <View style={{ gap: space[2] }}>
        <Text variant="h2">{t('clubs.claim.title', { name: club.name })}</Text>
        <Text muted>{t('clubs.claim.intro')}</Text>
        <Button
          variant="secondary"
          title={t('clubs.claim.proof')}
          icon={proof ? icons.confirm : undefined}
          onPress={() => void pickImage().then(setProof)}
        />
        <Text variant="caption" muted>
          {t('clubAccess.form.proofHint')}
        </Text>
        <Input
          label={t('clubAccess.form.role')}
          value={role}
          onChangeText={setRole}
          maxLength={80}
        />
        <Input
          label={t('clubs.claim.note')}
          value={note}
          onChangeText={setNote}
          maxLength={500}
          multiline
        />
        <Input
          label={t('clubs.claim.link')}
          value={link}
          onChangeText={setLink}
          autoCapitalize="none"
          keyboardType="url"
        />
        <Input
          label={t('clubAccess.form.coordinatorName')}
          value={coordinatorName}
          onChangeText={setCoordinatorName}
        />
        <Input
          label={t('clubAccess.form.coordinatorEmail')}
          value={coordinatorEmail}
          onChangeText={setCoordinatorEmail}
          autoCapitalize="none"
          keyboardType="email-address"
        />
        {error ? <Text accessibilityRole="alert">{error}</Text> : null}
        <Button
          title={t('clubs.claim.send')}
          disabled={!ready}
          loading={request.isPending || upload.isPending}
          onPress={() => void submit()}
        />
        <Button variant="ghost" title={t('common.cancel')} onPress={() => setOpen(false)} />
      </View>
    </Card>
  );
}
