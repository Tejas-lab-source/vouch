// @ts-check
import {
  completionRows,
  stateCodeKey,
  studentLocked,
  useMarkActivationSeen,
  useMyProfile,
  useStudentStatus,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Card, Icon, Sheet, Text, icons, useTheme } from '@vouch/ui-native';
import { useRouter } from 'expo-router';
import { View } from 'react-native';

/** Where each server action code opens in the app (ADR 0117). Unknown codes open the profile. */
const ACTION_ROUTES = new Map([
  ['edit_name', '/onboarding'],
  ['edit_basics', '/onboarding'],
  ['add_photos', '/onboarding'],
  ['edit_looking_for', '/onboarding'],
  ['edit_bio', '/onboarding'],
  ['edit_interests', '/onboarding'],
  ['edit_prompts', '/onboarding'],
  ['choose_privacy', '/onboarding'],
  ['open_completion', '/onboarding'],
  ['open_verification', '/verify-request'],
  ['open_reverification', '/profile'],
  ['choose_cover_photo', '/profile'],
]);

/** @param {string | null | undefined} action */
export const actionRoute = (action) => (action && ACTION_ROUTES.get(action)) || '/profile';

/**
 * Phase 24 (ADR 0117, D3, D11): the profile status card. Pending: the completion hub (done ÷ 9
 * from the server). Hidden: the safe reason and its action. Active: nothing.
 */
export function ProfileStatusCard() {
  const profile = useMyProfile();
  const router = useRouter();
  const { colors, space, radius } = useTheme();
  const state = profile.data?.profileState;
  if (!state || state.status === 'active') return null;
  const go = (/** @type {string} */ href) => router.push(/** @type {any} */ (href));

  if (state.status === 'pending') {
    const { percent, done, total, optional } = state.completion;
    const optionalDone = optional.filter((o) => o.state === 'done').length;
    return (
      <Card>
        <View style={{ gap: space[3] }}>
          <Text variant="h2" accessibilityRole="header">
            {t('profileState.hub.title')}
          </Text>
          <Text muted>
            {t('profileState.percent', { percent })} · {t('profileState.steps', { done, total })}
          </Text>
          <View
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: 100, now: percent }}
            style={{
              height: 8,
              borderRadius: radius.pill,
              backgroundColor: colors.border,
              overflow: 'hidden',
            }}
          >
            <View
              style={{ width: `${percent}%`, height: '100%', backgroundColor: colors.primary }}
            />
          </View>
          <Text variant="caption" muted>
            {t('profileState.hub.body')}
          </Text>
          {completionRows(state).map((row) => (
            <View
              key={row.key}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: space[2],
              }}
            >
              {row.state === 'done' ? (
                <Icon icon={icons.confirm} size={16} color={colors.success} />
              ) : null}
              <Text muted={row.state === 'done'} style={{ flex: 1 }}>
                {t(/** @type {any} */ (row.labelKey))}
              </Text>
              {row.state === 'done' ? null : (
                <Button
                  compact
                  variant="ghost"
                  title={t(/** @type {any} */ (row.stateKey))}
                  onPress={() => go(actionRoute(row.action))}
                />
              )}
            </View>
          ))}
          {optional.length > 0 ? (
            <Text variant="caption" muted>
              {t('profileState.optional.title')} ·{' '}
              {t('profileState.steps', { done: optionalDone, total: optional.length })}
            </Text>
          ) : null}
          <Button block title={t('profileState.hub.continue')} onPress={() => go('/onboarding')} />
        </View>
      </Card>
    );
  }

  const reason = state.hidden?.reason ?? 'under_review';
  const statusKey = state.status === 'under_review' ? 'underReview' : 'hidden';
  const action = state.hidden?.action ?? null;
  return (
    <Card>
      <View style={{ gap: space[2] }} accessibilityLiveRegion="polite">
        <Text variant="h2">{t(/** @type {any} */ (`profileState.status.${statusKey}`))}</Text>
        <Text>{t(/** @type {any} */ (`profileState.hidden.${stateCodeKey(reason)}`))}</Text>
        {action ? (
          <Button
            title={t(/** @type {any} */ (`profileState.action.${stateCodeKey(action)}`))}
            onPress={() => go(actionRoute(action))}
          />
        ) : null}
      </View>
    </Card>
  );
}

/** The one-time "You are live!" screen (ADR 0118, D12); closing it records that it was seen. */
export function ActivationScreen() {
  const profile = useMyProfile();
  const seen = useMarkActivationSeen();
  const { space } = useTheme();
  const show = profile.data?.profileState?.showActivation === true && !seen.isSuccess;
  const close = () => {
    if (!seen.isPending && !seen.isSuccess) seen.mutate();
  };
  return (
    <Sheet open={show} onClose={close} title={t('profileState.activated.title')}>
      <View style={{ gap: space[3] }}>
        <Text>{t('profileState.activated.body')}</Text>
        <Button block title={t('profileState.activated.cta')} onPress={close} />
      </View>
    </Sheet>
  );
}

/** D6: shown in place of a tab a pending profile cannot use yet (the server refuses it too). */
export function PendingLocked() {
  const router = useRouter();
  const { space } = useTheme();
  return (
    <View style={{ padding: space[4] }}>
      <Card>
        <View style={{ gap: space[3] }}>
          <Text>{t('profileState.locked')}</Text>
          <Button
            title={t('profileState.hub.continue')}
            onPress={() => router.push('/onboarding')}
          />
        </View>
      </Card>
    </View>
  );
}

/** True while onboarding.v2 is on and the profile is still pending (D6). */
export function usePendingProfile() {
  const profile = useMyProfile();
  return profile.data?.profileState?.status === 'pending';
}

/**
 * Phase 30 (D1, ADR 0139): shown in place of Clubs, the Feed, the College Hub, Events, Gossip,
 * Radar and People Search for a face-verified account. "Upload student ID" starts the upgrade
 * (a fresh live check, then the ID). The server refuses those features as well.
 */
export function StudentLocked() {
  const router = useRouter();
  const { space } = useTheme();
  return (
    <View style={{ padding: space[4] }}>
      <Card>
        <View style={{ gap: space[3] }} accessibilityRole="summary">
          <Text variant="h2" accessibilityRole="header">
            {t('student.required.title')}
          </Text>
          <Text>{t('student.required.body')}</Text>
          <Button
            title={t('student.required.action')}
            onPress={() => router.push('/verify?upgrade=1')}
          />
        </View>
      </Card>
    </View>
  );
}

/**
 * Phase 30 (D1): wraps a students-only screen. Renders it while loading or on an error (the
 * server still refuses); shows the explanation once the server says "not a verified student".
 * @param {{ children: import('react').ReactNode }} props
 */
export function StudentOnly({ children }) {
  const student = useStudentStatus();
  return studentLocked(student.data) ? <StudentLocked /> : <>{children}</>;
}
