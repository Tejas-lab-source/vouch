// @ts-check
import {
  PREVIEW_FIELDS,
  unavailableKey,
  useProfilePreview,
  useProfilePrivacy,
  useSetProfilePrivacy,
  useSnoozePrivacyPrompt,
  verifyHref,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Icon, Lock, Skeleton, Text, icons, useTheme } from '@vouch/ui-native';
import { usePathname, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { ProfileCard } from '../../entities/profile-card/ProfileCard.jsx';

/**
 * The two choices with a visual example of what others see (ADR 0080). Nothing is preselected
 * when `value` is null.
 * @param {{ value: 'public' | 'private' | null, onChoose: (mode: 'public' | 'private') => void, privateAvailable: boolean, unavailableReason: import('@vouch/features-core').ProfilePrivacy['unavailableReason'], disabled?: boolean }} props
 */
export function ModeChoice({ value, onChoose, privateAvailable, unavailableReason, disabled }) {
  const { colors, space, radius, minTouchTarget } = useTheme();
  const router = useRouter();
  const here = usePathname();
  /** @type {Array<{ mode: 'public' | 'private', locked: boolean }>} */
  const options = [
    { mode: 'public', locked: false },
    { mode: 'private', locked: !privateAvailable },
  ];
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={t('privacy.title')}
      style={{ gap: space[3] }}
    >
      {options.map(({ mode, locked }) => {
        const selected = value === mode;
        return (
          <Pressable
            key={mode}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected, disabled: disabled || locked }}
            accessibilityLabel={t(`privacy.${mode}.title`)}
            accessibilityHint={t(`privacy.${mode}.body`)}
            disabled={disabled || locked}
            onPress={() => onChoose(mode)}
            style={{
              minHeight: minTouchTarget,
              padding: space[3],
              gap: space[1],
              borderRadius: radius.card,
              borderWidth: selected ? 2 : 1,
              borderColor: selected ? colors.primary : colors.borderSubtle,
              opacity: locked ? 0.6 : 1,
            }}
          >
            <Text variant="label">{t(`privacy.${mode}.title`)}</Text>
            <Text muted>{t(`privacy.${mode}.body`)}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
              {mode === 'private' ? <Icon icon={Lock} size={16} /> : null}
              <Text variant="caption" muted>
                {t(`privacy.example.${mode}`)}
              </Text>
            </View>
          </Pressable>
        );
      })}
      {!privateAvailable ? (
        <Text variant="caption" muted>
          {t(unavailableKey(unavailableReason))}
        </Text>
      ) : null}
      {unavailableReason === 'no_face_verification' ? (
        <Button
          variant="secondary"
          title={t('privacy.verifyFace')}
          onPress={() => router.push(/** @type {any} */ (verifyHref(here)))}
        />
      ) : null}
    </View>
  );
}

/**
 * Onboarding: the visibility choice. Nothing is chosen at first.
 * @param {{ onDone?: () => void }} props
 */
export function OnboardingPrivacyChoice({ onDone }) {
  const { space } = useTheme();
  const privacy = useProfilePrivacy();
  const save = useSetProfilePrivacy();
  if (!privacy.data) return <Skeleton height={120} />;
  const data = privacy.data;
  // Flag off: no choice to make.
  if (!data.enabled) return null;
  return (
    <View style={{ gap: space[3] }}>
      <Text variant="h2">{t('onboarding.privacy.title')}</Text>
      <Text>{t('privacy.intro')}</Text>
      <ModeChoice
        value={data.mode}
        privateAvailable={data.privateAvailable}
        unavailableReason={data.unavailableReason}
        disabled={save.isPending}
        onChoose={(mode) => save.mutate({ mode }, { onSuccess: () => onDone?.() })}
      />
      {data.mode === null ? <Text accessibilityRole="alert">{t('privacy.choose')}</Text> : null}
      {save.isError ? <Text accessibilityRole="alert">{t('privacy.error.noCover')}</Text> : null}
    </View>
  );
}

/** Settings → Privacy: mode, preview fields, cover photo and "See as others see you". */
export function ProfilePrivacySettings() {
  const { space, colors, minTouchTarget } = useTheme();
  const privacy = useProfilePrivacy();
  const save = useSetProfilePrivacy();
  const [previewing, setPreviewing] = useState(false);
  if (!privacy.data) return <Skeleton height={120} />;
  const data = privacy.data;
  if (!data.enabled) return <Text muted>{t('privacy.disabled')}</Text>;
  const visible = new Set(data.visibleFields);
  return (
    <View style={{ gap: space[3] }}>
      <ModeChoice
        value={data.mode}
        privateAvailable={data.privateAvailable}
        unavailableReason={data.unavailableReason}
        disabled={save.isPending}
        onChoose={(mode) => save.mutate({ mode })}
      />
      {data.movePending ? <Text accessibilityRole="alert">{t('privacy.moving')}</Text> : null}
      {data.mode === 'private' ? (
        <>
          <Text variant="label">{t('privacy.fields.title')}</Text>
          <Text variant="caption" muted>
            {t('privacy.fields.body')}
          </Text>
          {PREVIEW_FIELDS.map((field) => (
            <Pressable
              key={field}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: visible.has(field), disabled: save.isPending }}
              accessibilityLabel={t(`privacy.field.${field}`)}
              onPress={() => {
                const next = new Set(visible);
                if (next.has(field)) next.delete(field);
                else next.add(field);
                save.mutate({ visibleFields: PREVIEW_FIELDS.filter((f) => next.has(f)) });
              }}
              style={{ minHeight: minTouchTarget, justifyContent: 'center' }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
                <View
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: 4,
                    borderWidth: 1.5,
                    borderColor: visible.has(field) ? colors.primary : colors.border,
                    backgroundColor: visible.has(field) ? colors.primary : 'transparent',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {visible.has(field) ? (
                    <Icon icon={icons.confirm} size={16} color={colors.onPrimary} />
                  ) : null}
                </View>
                <Text>{t(`privacy.field.${field}`)}</Text>
              </View>
            </Pressable>
          ))}
          <Text variant="caption" muted>
            {t('privacy.fields.styleNote')}
          </Text>
          <Text variant="label">{t('privacy.cover.title')}</Text>
          <Text variant="caption" muted>
            {t('privacy.cover.body')}
          </Text>
          {data.eligiblePhotoIds.length === 0 ? (
            <Text>{t('privacy.cover.none')}</Text>
          ) : (
            data.eligiblePhotoIds.map((/** @type {string} */ id, /** @type {number} */ i) => (
              <Button
                key={id}
                variant={id === data.coverPhotoId ? 'primary' : 'secondary'}
                title={`${i + 1}. ${id === data.coverPhotoId ? t('privacy.cover.current') : t('privacy.cover.choose')}`}
                onPress={() => save.mutate({ coverPhotoId: id })}
              />
            ))
          )}
        </>
      ) : null}
      <Text variant="caption" color={colors.textMuted}>
        {t('privacy.limit.note')}
      </Text>
      <Text variant="caption" muted>
        {t('privacy.help.draft')}. {t('privacy.help.body')}
      </Text>
      {save.isError ? <Text accessibilityRole="alert">{t('privacy.error.noCover')}</Text> : null}
      {data.mode !== null ? (
        <Button
          variant="secondary"
          title={t('privacy.preview.button')}
          onPress={() => setPreviewing(!previewing)}
        />
      ) : null}
      {previewing ? <PreviewPanel /> : null}
    </View>
  );
}

/** "See as others see you": the server's own preview card, refetched if a photo URL expired. */
function PreviewPanel() {
  const preview = useProfilePreview();
  if (!preview.data) return <Skeleton height={200} />;
  return (
    <View accessibilityLabel={t('privacy.preview.title')}>
      <ProfileCard card={preview.data} onPhotoError={() => void preview.refetch()} />
    </View>
  );
}

/** The one-time prompt for existing users (ADR 0086). Shown only while the server says it is due. */
export function PrivacyPrompt() {
  const { space, colors, radius } = useTheme();
  const privacy = useProfilePrivacy();
  const snooze = useSnoozePrivacyPrompt();
  if (!privacy.data?.enabled || !privacy.data.promptDue) return null;
  return (
    <View
      accessibilityLabel={t('privacy.prompt.title')}
      style={{
        padding: space[4],
        gap: space[2],
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: colors.borderSubtle,
      }}
    >
      <Text variant="label">{t('privacy.prompt.title')}</Text>
      <Text>{t('privacy.prompt.body')}</Text>
      <Button
        variant="ghost"
        title={t('privacy.prompt.later')}
        loading={snooze.isPending}
        onPress={() => snooze.mutate()}
      />
    </View>
  );
}
