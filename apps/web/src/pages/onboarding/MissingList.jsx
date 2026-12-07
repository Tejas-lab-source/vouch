// @ts-check
import { t } from '@vouch/i18n';
import { Card } from '@vouch/ui-web';
import { PhotoManager } from '../../features/photo-manager/PhotoManager.jsx';
import { BasicsForm, InterestedInForm } from '../../features/profile-fields/forms.jsx';
import {
  BioForm,
  InterestsForm,
  LookingForForm,
  PromptsForm,
} from '../../features/profile-v2/forms.jsx';

/** @type {Map<string, import('@vouch/i18n').MessageKey>} */
const LABELS = new Map([
  ['name', 'onboarding.step.name'],
  ['gender', 'onboarding.step.name'],
  ['interestedIn', 'onboarding.step.interestedIn'],
  ['photos', 'onboarding.step.photos'],
  ['lookingFor', 'onboarding.step.lookingFor'],
  ['bio', 'onboarding.step.bio'],
  ['interests', 'onboarding.step.interests'],
  ['prompts', 'onboarding.step.prompts'],
  ['privacy', 'onboarding.privacy.title'],
]);

/**
 * What an active profile still needs, as a plain list.
 * @param {{ profile: Pick<import('@vouch/features-core').OwnProfile, 'missing' | 'missingRequirements'> }} props
 */
export function MissingList({ profile }) {
  const missing = [...new Set(profile.missingRequirements ?? profile.missing)];
  if (missing.length === 0) return null;
  return (
    <ul className="w-missing">
      {missing.map((code) => (
        <li key={code}>{t(/** @type {import('@vouch/i18n').MessageKey} */ (LABELS.get(code)))}</li>
      ))}
    </ul>
  );
}

/**
 * "Complete your profile" (ADR 0051): only the missing items, each with its own editor right
 * here (an account that is not onboarded cannot open the profile tab).
 * @param {{ profile: import('@vouch/features-core').OwnProfile }} props
 */
export function UpgradeEditors({ profile }) {
  const missing = new Set(profile.missingRequirements ?? profile.missing);
  const save = t('profile.save');
  return (
    <>
      {missing.has('name') || missing.has('gender') ? (
        <Card as="section" aria-label={t('onboarding.step.name')}>
          <BasicsForm profile={profile} submitLabel={save} />
        </Card>
      ) : null}
      {missing.has('interestedIn') ? (
        <Card as="section" aria-label={t('onboarding.step.interestedIn')}>
          <InterestedInForm profile={profile} submitLabel={save} />
        </Card>
      ) : null}
      {missing.has('lookingFor') ? (
        <Card as="section" aria-label={t('onboarding.step.lookingFor')}>
          <LookingForForm profile={profile} submitLabel={save} />
        </Card>
      ) : null}
      {missing.has('photos') ? (
        <Card as="section" aria-label={t('onboarding.step.photos')}>
          <PhotoManager profile={profile} />
        </Card>
      ) : null}
      {missing.has('bio') ? (
        <Card as="section" aria-label={t('onboarding.step.bio')}>
          <BioForm profile={profile} submitLabel={save} />
        </Card>
      ) : null}
      {missing.has('interests') ? (
        <Card as="section" aria-label={t('onboarding.step.interests')}>
          <InterestsForm profile={profile} submitLabel={save} />
        </Card>
      ) : null}
      {missing.has('prompts') ? (
        <Card as="section" aria-label={t('onboarding.step.prompts')}>
          <PromptsForm profile={profile} submitLabel={save} />
        </Card>
      ) : null}
    </>
  );
}
