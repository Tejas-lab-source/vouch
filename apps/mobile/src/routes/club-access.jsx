// @ts-check
import { t } from '@vouch/i18n';
import { Stack } from 'expo-router';
import { ClubAccessScreen } from '../pages/club-access/ClubAccessScreen.jsx';

export default function ClubAccess() {
  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: t('clubAccess.title') }} />
      <ClubAccessScreen />
    </>
  );
}
