// @ts-check
import { t } from '@vouch/i18n';
import { Card, Text } from '@vouch/ui-native';
import { View } from 'react-native';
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

/** What an active profile still needs, as a plain list. @param {{ profile: import('@vouch/features-core').OwnProfile }} props */
export function MissingList({ profile }) {
  const missing = [...new Set(profile.missingRequirements ?? profile.missing)];
  return (
    <View>
      {missing.map((code) => (
        <Text key={code}>
          • {t(/** @type {import('@vouch/i18n').MessageKey} */ (LABELS.get(code)))}
        </Text>
      ))}
    </View>
  );
}

/**
 * "Complete your profile" (ADR 0051): only the missing items, each with its editor here (an
 * account that is not onboarded cannot open the profile tab).
 * @param {{ profile: import('@vouch/features-core').OwnProfile }} props
 */
export function UpgradeEditors({ profile }) {
  const missing = new Set(profile.missingRequirements ?? profile.missing);
  const save = t('profile.save');
  return (
    <View style={{ gap: 16 }}>
      {missing.has('name') || missing.has('gender') ? (
        <Card>
          <BasicsForm profile={profile} submitLabel={save} />
        </Card>
      ) : null}
      {missing.has('interestedIn') ? (
        <Card>
          <InterestedInForm profile={profile} submitLabel={save} />
        </Card>
      ) : null}
      {missing.has('lookingFor') ? (
        <Card>
          <LookingForForm profile={profile} submitLabel={save} />
        </Card>
      ) : null}
      {missing.has('photos') ? (
        <Card>
          <PhotoManager profile={profile} />
        </Card>
      ) : null}
      {missing.has('bio') ? (
        <Card>
          <BioForm profile={profile} submitLabel={save} />
        </Card>
      ) : null}
      {missing.has('interests') ? (
        <Card>
          <InterestsForm profile={profile} submitLabel={save} />
        </Card>
      ) : null}
      {missing.has('prompts') ? (
        <Card>
          <PromptsForm profile={profile} submitLabel={save} />
        </Card>
      ) : null}
    </View>
  );
}
