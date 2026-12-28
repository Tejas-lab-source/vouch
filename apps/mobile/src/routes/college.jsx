// @ts-check
import { t } from '@vouch/i18n';
import { StudentOnly } from '../features/profile-status/ProfileStatus.jsx';
import { Stack } from 'expo-router';
import { CollegeHubScreen } from '../pages/college/CollegeHubScreen.jsx';

export default function College() {
  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: t('college.hub.title') }} />
      <StudentOnly>
        <CollegeHubScreen />
      </StudentOnly>
    </>
  );
}
