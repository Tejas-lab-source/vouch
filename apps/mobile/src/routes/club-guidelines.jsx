// @ts-check
import { t } from '@vouch/i18n';
import { Stack } from 'expo-router';
import { ClubGuidelinesScreen } from '../pages/club-guidelines/ClubGuidelinesScreen.jsx';

export default function ClubGuidelines() {
  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: t('clubGuidelines.title') }} />
      <ClubGuidelinesScreen />
    </>
  );
}
