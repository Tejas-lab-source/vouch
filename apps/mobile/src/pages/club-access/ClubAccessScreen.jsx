// @ts-check
import {
  useClubCategories,
  useClubAccessUpload,
  useClubFeedEnabled,
  useCollegeClubs,
  useMyClubAccess,
  useRenewClubAccess,
  useRequestClubAccess,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import {
  Button,
  Card,
  EmptyState,
  Input,
  ListItem,
  Skeleton,
  StatusBadge,
  Text,
  Toast,
  icons,
  useTheme,
} from '@vouch/ui-native';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { captchaToken } from '../../shared/lib/captcha.js';
import { Choice } from '../../shared/ui/Choice.jsx';

const STATUS = /** @type {const} */ ({
  pending: ['pending', 'clubAccess.status.pending'],
  approved: ['approved', 'clubAccess.status.approved'],
  rejected: ['rejected', 'clubAccess.status.rejected'],
  withdrawn: ['rejected', 'clubAccess.status.withdrawn'],
});

/** @param {string} iso */
const day = (iso) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' });

/** Account → "Get club access" (Phase 15B): grants, requests with reasons, and the form. */
export function ClubAccessScreen() {
  const { space } = useTheme();
  const router = useRouter();
  const enabled = useClubFeedEnabled();
  const access = useMyClubAccess();
  const renew = useRenewClubAccess();
  if (!enabled) return <EmptyState title={t('feed.notFound')} />;
  if (!access.data) return <Skeleton height={200} />;
  const { requests, grants, eligible, guidelinesVersion } = access.data;
  const open = requests.some((/** @type {any} */ r) => r.status === 'pending');
  return (
    <ScrollView
      style={{ backgroundColor: 'transparent' }}
      contentContainerStyle={{ padding: space[4], gap: space[4] }}
    >
      <Text muted>{t('clubAccess.intro')}</Text>
      {grants.length > 0 ? (
        <Card>
          <Text variant="h2">{t('clubAccess.yourClubs')}</Text>
          {grants.map((/** @type {any} */ g) => (
            <View key={g.grantId} style={{ gap: space[2], marginTop: space[2] }}>
              <ListItem
                title={g.club.name}
                subtitle={t('clubAccess.expires', { date: day(g.expiresAt) })}
              />
              <Button
                compact
                title={t('clubAccess.post')}
                onPress={() => router.push(`/club-posting/${g.club.clubId}`)}
              />
              {g.renewable ? (
                <Button
                  compact
                  variant="secondary"
                  title={t('clubAccess.renew')}
                  loading={renew.isPending}
                  onPress={() =>
                    renew.mutate({ grantId: g.grantId, roleInClub: 'Officer', guidelinesVersion })
                  }
                />
              ) : null}
            </View>
          ))}
          {renew.isSuccess ? <Toast message={t('clubAccess.renewSent')} tone="success" /> : null}
        </Card>
      ) : null}
      {requests.length > 0 ? (
        <Card>
          <Text variant="h2">{t('clubAccess.requests')}</Text>
          {requests.map((/** @type {any} */ r) => {
            const [tone, key] = STATUS[/** @type {keyof typeof STATUS} */ (r.status)];
            return (
              <ListItem
                key={r.requestId}
                title={r.club.name}
                subtitle={
                  r.decisionReason
                    ? t('clubAccess.reason', { reason: r.decisionReason })
                    : day(r.createdAt)
                }
                trailing={<StatusBadge status={tone}>{t(key)}</StatusBadge>}
              />
            );
          })}
        </Card>
      ) : null}
      {eligible !== 'ok' ? (
        <Toast
          tone="error"
          message={t(
            eligible === 'graduation_lapsed'
              ? 'clubAccess.graduationLapsed'
              : 'clubAccess.notEligible',
          )}
        />
      ) : open ? (
        <Text muted>{t('clubAccess.open')}</Text>
      ) : (
        <RequestForm guidelinesVersion={guidelinesVersion} />
      )}
    </ScrollView>
  );
}

async function pickImage() {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    exif: false,
    quality: 1,
  });
  return result.canceled ? null : (result.assets[0] ?? null);
}

/** @param {{ guidelinesVersion: string }} props */
function RequestForm({ guidelinesVersion }) {
  // Phase 26: the Phase 15B categories while clubs.v1 is off.
  const categories = useClubCategories();
  const { space } = useTheme();
  const router = useRouter();
  const request = useRequestClubAccess();
  const upload = useClubAccessUpload();
  const [mode, setMode] = useState(/** @type {'existing' | 'new'} */ ('existing'));
  const [q, setQ] = useState('');
  const clubs = useCollegeClubs(q);
  const [clubId, setClubId] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('other');
  const [about, setAbout] = useState('');
  const [role, setRole] = useState('');
  const [link, setLink] = useState('');
  const [coordinatorName, setCoordinatorName] = useState('');
  const [coordinatorEmail, setCoordinatorEmail] = useState('');
  const [proof, setProof] = useState(/** @type {any} */ (null));
  const [logo, setLogo] = useState(/** @type {any} */ (null));
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  if (request.isSuccess) return <Toast message={t('clubAccess.form.sent')} tone="success" />;

  async function submit() {
    setError(null);
    try {
      const proofUploadId = proof
        ? await upload.mutateAsync({ purpose: 'club_proof', file: proof })
        : undefined;
      const logoUploadId =
        mode === 'new' && logo
          ? await upload.mutateAsync({ purpose: 'club_logo', file: logo })
          : undefined;
      await request.mutateAsync(
        /** @type {any} */ ({
          ...(mode === 'existing'
            ? { clubId }
            : { proposed: { name, category, about, ...(logoUploadId ? { logoUploadId } : {}) } }),
          roleInClub: role,
          clubLink: link,
          coordinatorName,
          coordinatorEmail,
          ...(proofUploadId ? { proofUploadId } : {}),
          guidelinesVersion,
          turnstileToken: await captchaToken(),
        }),
      );
    } catch (err) {
      const code = /** @type {any} */ (err)?.code;
      setError(
        code === 'CLUB_POSTERS_FULL'
          ? t('clubAccess.form.full')
          : (/** @type {any} */ (err)?.message ?? t('common.error')),
      );
    }
  }

  return (
    <Card>
      <View style={{ gap: space[2] }}>
        <Text variant="h2">{t('clubAccess.form.title')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          <Choice
            label={t('clubAccess.form.existing')}
            selected={mode === 'existing'}
            onPress={() => setMode('existing')}
          />
          <Choice
            label={t('clubAccess.form.new')}
            selected={mode === 'new'}
            onPress={() => setMode('new')}
          />
        </View>
        {mode === 'existing' ? (
          <>
            <Input label={t('clubAccess.form.search')} value={q} onChangeText={setQ} />
            {(clubs.data ?? []).length === 0 ? (
              <Text muted>{t('clubAccess.form.noClubs')}</Text>
            ) : null}
            {(clubs.data ?? []).map((/** @type {any} */ c) => (
              <Choice
                key={c.clubId}
                wide
                label={c.name}
                selected={clubId === c.clubId}
                onPress={() => setClubId(c.clubId)}
              />
            ))}
          </>
        ) : (
          <>
            <Input
              label={t('clubAccess.form.name')}
              value={name}
              onChangeText={setName}
              maxLength={80}
            />
            <Text variant="label">{t('clubAccess.form.category')}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {categories.map(([v, key]) => (
                <Choice
                  key={v}
                  label={t(key)}
                  selected={category === v}
                  onPress={() => setCategory(v)}
                />
              ))}
            </View>
            <Input
              label={t('clubAccess.form.about')}
              value={about}
              onChangeText={setAbout}
              maxLength={1000}
              multiline
            />
            <Button
              variant="secondary"
              title={t('clubAccess.form.logo')}
              icon={logo ? icons.confirm : undefined}
              onPress={() => void pickImage().then(setLogo)}
            />
          </>
        )}
        <Input
          label={t('clubAccess.form.role')}
          value={role}
          onChangeText={setRole}
          maxLength={80}
        />
        <Input
          label={t('clubAccess.form.link')}
          hint={t('clubAccess.form.linkHint')}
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
          hint={t('clubAccess.form.coordinatorHint')}
          value={coordinatorEmail}
          onChangeText={setCoordinatorEmail}
          autoCapitalize="none"
          keyboardType="email-address"
        />
        <Button
          variant="secondary"
          title={t('clubAccess.form.proof')}
          icon={proof ? icons.confirm : undefined}
          onPress={() => void pickImage().then(setProof)}
        />
        <Text variant="caption" muted>
          {t('clubAccess.form.proofHint')}
        </Text>
        <Choice
          kind="checkbox"
          wide
          label={t('clubAccess.form.guidelines', { version: guidelinesVersion })}
          selected={agreed}
          onPress={() => setAgreed(!agreed)}
        />
        <Button
          variant="ghost"
          title={t('clubAccess.form.readGuidelines')}
          onPress={() => router.push('/club-guidelines')}
        />
        {error ? <Toast message={error} tone="error" /> : null}
        <Button
          title={upload.isPending ? t('clubAccess.form.uploading') : t('clubAccess.form.send')}
          loading={request.isPending || upload.isPending}
          disabled={!agreed || (mode === 'existing' && !clubId)}
          onPress={() => void submit()}
        />
      </View>
    </Card>
  );
}
