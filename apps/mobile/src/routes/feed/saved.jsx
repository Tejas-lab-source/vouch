// @ts-check
import { t } from '@vouch/i18n';
import { Stack } from 'expo-router';
import { SavedScreen } from '../../pages/feed/SavedScreen.jsx';

export default function Saved() {
  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: t('feed.savedTitle') }} />
      <SavedScreen />
    </>
  );
}
