// @ts-check
import {
  needsProfileUpgrade,
  OPTIONAL_STEPS,
  photosChecking,
  relaxedProfile,
  useOnboarding,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, EmptyState, Illustration, Skeleton, Wordmark } from '@vouch/ui-web';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { OnboardingPrivacyChoice } from '../../features/profile-privacy/ProfilePrivacy.jsx';
import { OnboardingSearchChoice } from '../../features/search/OnboardingSearchChoice.jsx';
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
import { SimpleBasicsForm, SimpleMatchForm } from '../../features/profile-fields/simple-forms.jsx';
import { MissingList, UpgradeEditors } from './MissingList.jsx';
import { PhotoCheckNotice } from '../../widgets/photo-check/PhotoCheck.jsx';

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
  // Phase 33 (`onboarding.simple.v1`): who to meet and what you are looking for, together.
  ['match', 'simple.onboarding.match.title'],
]);

/**
 * Onboarding after sign-up: twelve screens, saved on the server after each one (ADR 0053), so
 * closing the tab or switching device resumes where the person left off. An older account
 * that only lacks the Phase 16 fields sees one "Complete your profile" screen instead.
 */
export function OnboardingPage() {
  const onboarding = useOnboarding();
  const navigate = useNavigate();
  const heading = useRef(/** @type {HTMLHeadingElement | null} */ (null));
  const { step, profile } = onboarding;
  // Phase 21: with `search.v1` on, the discoverability choice is required before finishing.
  const [searchChosen, setSearchChosen] = useState(true);

  // Move focus to the new step's heading, so screen readers announce it.
  useEffect(() => {
    heading.current?.focus();
  }, [step]);
  // Phase 33 (`onboarding.simple.v1`): no extra "You are all set" screen; Discover itself shows
  // whether photos are still being checked.
  const skipDone = step === 'done' && Boolean(onboarding.simple);
  useEffect(() => {
    if (skipDone) navigate('/', { replace: true });
  }, [skipDone, navigate]);

  if (onboarding.isLoading || !profile || !step) {
    return (
      <main className="w-page w-page--narrow" aria-busy="true" aria-label={t('common.loading')}>
        <Skeleton height={32} />
      </main>
    );
  }
  if (step === 'done') {
    return (
      <main className="w-page w-page--narrow">
        <EmptyState
          art={<Illustration name="campus" className="w-empty-art" />}
          title={t('onboarding.done.title')}
          body={profile.status === 'pending' ? t('onboarding.done.body') : undefined}
          action={
            <Button onClick={() => navigate('/', { replace: true })}>
              {t('onboarding.done.action')}
            </Button>
          }
        />
      </main>
    );
  }
  const index = onboarding.index;
  const optional = OPTIONAL_STEPS.includes(/** @type {any} */ (step));
  const onSaved = () => void onboarding.next();
  const finish = () => void onboarding.finish().catch(() => {});
  const upgrade = needsProfileUpgrade(profile);
  // Phase 33: with the simple rules, bio and prompts are optional (also for older accounts).
  const simple = onboarding.simple;
  const relaxed = relaxedProfile(profile, simple);
  // What blocks finishing: with onboarding.simple.v1, photos being checked count.
  const missing = onboarding.missing;
  const photosBlocked = missing.includes('photos');
  return (
    <main className="w-page w-page--narrow">
      <div className="w-brand">
        <Wordmark height={22} />
      </div>
      {upgrade ? null : (
        <>
          <p className="v-field__hint">
            {t('onboarding.progress', { step: index + 1, total: onboarding.total })}
          </p>
          <progress
            className="w-progress"
            max={onboarding.total}
            value={index + 1}
            aria-hidden="true"
          />
        </>
      )}
      <h1 className="w-title" tabIndex={-1} ref={heading}>
        {t(/** @type {import('@vouch/i18n').MessageKey} */ (TITLES.get(step)))}
      </h1>
      {step === 'upgrade' ? (
        <>
          <p>{t('onboarding.upgrade.body')}</p>
          <UpgradeEditors profile={relaxed} />
          {simple && (relaxed.missingRequirements?.length ?? 0) === 0 ? (
            <p role="status">{t('simple.upgrade.ready')}</p>
          ) : null}
          <Button
            block
            disabled={(relaxed.missingRequirements?.length ?? 0) > 0 || onboarding.finishing}
            loading={onboarding.finishing}
            onClick={finish}
          >
            {t('onboarding.upgrade.action')}
          </Button>
        </>
      ) : null}
      {step === 'basics' && simple ? (
        <SimpleBasicsForm profile={profile} onSaved={onSaved} />
      ) : null}
      {step === 'basics' && !simple ? <BasicsForm profile={profile} onSaved={onSaved} /> : null}
      {step === 'match' ? <SimpleMatchForm profile={profile} onSaved={onSaved} /> : null}
      {step === 'interestedIn' ? <InterestedInForm profile={profile} onSaved={onSaved} /> : null}
      {step === 'ageRange' ? <AgeRangeForm profile={profile} onSaved={onSaved} /> : null}
      {step === 'lookingFor' ? <LookingForForm profile={profile} onSaved={onSaved} /> : null}
      {step === 'photos' ? (
        <>
          <PhotoManager profile={profile} />
          {/* Phase 33: photos being checked no longer block setup (onboarding.simple.v1). */}
          {onboarding.simple ? <PhotoCheckNotice profile={profile} /> : null}
          {photosBlocked ? (
            <p className="v-field__hint">
              {t(onboarding.simple ? 'simple.photos.needTwo' : 'onboarding.photos.needMore')}
            </p>
          ) : null}
          <Button block disabled={photosBlocked} onClick={onSaved}>
            {onboarding.simple && photosChecking(profile) > 0
              ? t('simple.photos.continueNow')
              : t('common.continue')}
          </Button>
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
        <>
          <OnboardingPrivacyChoice />
          <OnboardingSearchChoice onState={setSearchChosen} />
          {searchChosen ? null : <p role="status">{t('onboarding.search.needed')}</p>}
          <p>{t('onboarding.summary.body')}</p>
          {simple ? (
            <>
              <p className="v-field__hint">
                {t('simple.onboarding.ageNote', { min: profile.minAge, max: profile.maxAge })}
              </p>
              <p className="v-field__hint">{t('simple.onboarding.later')}</p>
            </>
          ) : null}
          {missing.length > 0 ? (
            <>
              <p role="alert">{t('onboarding.summary.incomplete')}</p>
              <MissingList profile={relaxed} />
            </>
          ) : null}
          {onboarding.finishError ? (
            <p className="v-field__error" role="alert">
              {t('common.error')}
            </p>
          ) : null}
          <Button
            block
            loading={onboarding.finishing}
            disabled={missing.length > 0 || !searchChosen}
            onClick={finish}
          >
            {t('onboarding.summary.action')}
          </Button>
        </>
      ) : null}
      {step !== 'upgrade' ? (
        <div className="w-row">
          {index > 0 ? (
            <Button variant="ghost" onClick={() => void onboarding.back()}>
              {t('onboarding.back')}
            </Button>
          ) : null}
          {optional ? (
            <Button variant="ghost" onClick={onSaved}>
              {t('onboarding.skip')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </main>
  );
}
