// @ts-check
import { useSession } from '@vouch/features-core';
import { Redirect, Stack } from 'expo-router';
import { t } from '@vouch/i18n';
import { VerifyRequestScreen } from '../pages/verify/VerifyRequestScreen.jsx';

/** A moderator's request for a live face check (Phase 15A). */
export default function VerifyRequest() {
  const { signedIn } = useSession();
  if (!signedIn) return <Redirect href="/sign-in" />;
  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: t('verifyRequest.title') }} />
      <VerifyRequestScreen />
    </>
  );
}
