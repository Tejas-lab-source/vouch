// @ts-check
import { t } from '@vouch/i18n';
import { StudentOnly } from '../../features/profile-status/ProfileStatus.jsx';
import { Stack } from 'expo-router';
import { SavedScreen } from '../../pages/feed/SavedScreen.jsx';

export default function Saved() {
  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: t('feed.savedTitle') }} />
      <StudentOnly>
        <SavedScreen />
      </StudentOnly>
    </>
  );
}
