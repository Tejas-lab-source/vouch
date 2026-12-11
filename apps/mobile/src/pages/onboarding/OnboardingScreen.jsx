// @ts-check
import {
  needsProfileUpgrade,
  ONBOARDING_STEPS,
  OPTIONAL_STEPS,
  useOnboarding,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, EmptyState, Skeleton, Text, useTheme, Wordmark } from '@vouch/ui-native';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { OnboardingSearchChoice } from '../../features/search/OnboardingSearchChoice.jsx';
import { OnboardingPrivacyChoice } from '../../features/profile-privacy/ProfilePrivacy.jsx';
import { PhotoManager } from '../../features/photo-manager/PhotoManager.jsx';
import {
  AgeRangeForm,
  BasicsForm,
  InterestedInForm,
} from '../../features/profile-fields/forms.jsx';
import {
  BioForm,
  DealbreakersForm,
  InterestsForm,
  LifestyleForm,
  LookingForForm,
  PromptsForm,
  RelationshipStyleForm,
} from '../../features/profile-v2/forms.jsx';
import { MissingList, UpgradeEditors } from './UpgradeEditors.jsx';
import { CampusIllustration } from '../../shared/ui/Illustration.jsx';

/** @type {Map<string, import('@vouch/i18n').MessageKey>} */
const TITLES = new Map([
  ['basics', 'onboarding.basics.title'],
  ['interestedIn', 'onboarding.interestedIn.title'],
  ['ageRange', 'onboarding.ageRange.title'],
  ['lookingFor', 'onboarding.lookingFor.title'],
  ['photos', 'onboarding.photos.title'],
  ['bio', 'onboarding.bio.title'],
  ['interests', 'onboarding.interests.title'],
  ['prompts', 'onboarding.prompts.title'],
  ['lifestyle', 'onboarding.lifestyle.title'],
  ['relationshipStyle', 'onboarding.relationshipStyle.title'],
  ['dealbreakers', 'onboarding.dealbreakers.title'],
  ['summary', 'onboarding.summary.title'],
  ['upgrade', 'onboarding.upgrade.title'],
]);

/**
 * Onboarding: twelve screens saved on the server after each one (ADR 0053), so it resumes on
 * any device. An older account that only lacks the Phase 16 fields sees "Complete your
 * profile" instead. The logic is shared with the web in features-core.
 */
export function OnboardingScreen() {
  const { colors, space } = useTheme();
  const router = useRouter();
  const onboarding = useOnboarding();
  const { step, profile } = onboarding;
  // Phase 21: with `search.v1` on, the discoverability choice is required before finishing.
  const [searchChosen, setSearchChosen] = useState(true);
  if (onboarding.isLoading || !profile || !step) return <Skeleton height={32} />;
  if (step === 'done') {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
        <EmptyState
          art={<CampusIllustration width={300} />}
          title={t('onboarding.done.title')}
          body={profile.status === 'pending' ? t('onboarding.done.body') : undefined}
          action={
            <Button title={t('onboarding.done.action')} onPress={() => router.replace('/(tabs)')} />
          }
        />
      </SafeAreaView>
    );
  }
  const index = onboarding.index;
  const upgrade = needsProfileUpgrade(profile);
  const optional = OPTIONAL_STEPS.includes(/** @type {any} */ (step));
  const onSaved = () => void onboarding.next();
  const finish = () => void onboarding.finish().catch(() => {});
  const incomplete = (profile.missingRequirements?.length ?? 0) > 0;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView contentContainerStyle={{ padding: space[5] }} keyboardShouldPersistTaps="handled">
        <Wordmark height={22} />
        {upgrade ? null : (
          <>
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{ flexDirection: 'row', gap: space[1], marginTop: space[4] }}
            >
              {ONBOARDING_STEPS.map((name, i) => (
                <View
                  key={name}
                  style={{
                    flex: 1,
                    height: 5,
                    borderRadius: 3,
                    backgroundColor: i <= index ? colors.primary : colors.secondary,
                  }}
                />
              ))}
            </View>
            <Text variant="caption" muted style={{ marginTop: space[2] }}>
              {t('onboarding.progress', { step: index + 1, total: ONBOARDING_STEPS.length })}
            </Text>
          </>
        )}
        <Text
          variant="h1"
          accessibilityRole="header"
          style={{ marginTop: space[2], marginBottom: space[5] }}
        >
          {t(/** @type {import('@vouch/i18n').MessageKey} */ (TITLES.get(step)))}
        </Text>
        {step === 'upgrade' ? (
          <View style={{ gap: space[4] }}>
            <Text>{t('onboarding.upgrade.body')}</Text>
            <UpgradeEditors profile={profile} />
            <Button
              title={t('onboarding.upgrade.action')}
              loading={onboarding.finishing}
              disabled={incomplete || !searchChosen}
              onPress={finish}
            />
          </View>
        ) : null}
        {step === 'basics' ? <BasicsForm profile={profile} onSaved={onSaved} /> : null}
        {step === 'interestedIn' ? <InterestedInForm profile={profile} onSaved={onSaved} /> : null}
        {step === 'ageRange' ? <AgeRangeForm profile={profile} onSaved={onSaved} /> : null}
        {step === 'lookingFor' ? <LookingForForm profile={profile} onSaved={onSaved} /> : null}
        {step === 'photos' ? (
          <>
            <PhotoManager profile={profile} />
            {profile.missing.includes('photos') ? (
              <Text variant="caption" muted style={{ marginBottom: space[2] }}>
                {t('onboarding.photos.needMore')}
              </Text>
            ) : null}
            <Button
              title={t('common.continue')}
              disabled={profile.missing.includes('photos')}
              onPress={onSaved}
            />
          </>
        ) : null}
        {step === 'bio' ? <BioForm profile={profile} onSaved={onSaved} /> : null}
        {step === 'interests' ? <InterestsForm profile={profile} onSaved={onSaved} /> : null}
        {step === 'prompts' ? <PromptsForm profile={profile} onSaved={onSaved} /> : null}
        {step === 'lifestyle' ? <LifestyleForm profile={profile} onSaved={onSaved} /> : null}
        {step === 'relationshipStyle' ? (
          <RelationshipStyleForm profile={profile} onSaved={onSaved} />
        ) : null}
        {step === 'dealbreakers' ? <DealbreakersForm profile={profile} onSaved={onSaved} /> : null}
        {step === 'summary' ? (
          <View style={{ gap: space[3] }}>
            <OnboardingPrivacyChoice />
            <OnboardingSearchChoice onState={setSearchChosen} />
            {searchChosen ? null : (
              <Text accessibilityRole="alert">{t('onboarding.search.needed')}</Text>
            )}
            <Text>{t('onboarding.summary.body')}</Text>
            {incomplete ? (
              <>
                <Text accessibilityRole="alert">{t('onboarding.summary.incomplete')}</Text>
                <MissingList profile={profile} />
              </>
            ) : null}
            {onboarding.finishError ? (
              <Text accessibilityRole="alert" color={colors.dangerText}>
                {t('common.error')}
              </Text>
            ) : null}
            <Button
              title={t('onboarding.summary.action')}
              loading={onboarding.finishing}
              disabled={incomplete}
              onPress={finish}
            />
          </View>
        ) : null}
        {step !== 'upgrade' ? (
          <View style={{ flexDirection: 'row', gap: space[2], marginTop: space[3] }}>
            {index > 0 ? (
              <Button
                variant="ghost"
                title={t('onboarding.back')}
                onPress={() => void onboarding.back()}
              />
            ) : null}
            {optional ? (
              <Button variant="ghost" title={t('onboarding.skip')} onPress={onSaved} />
            ) : null}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
