// @ts-check
import { t } from '@vouch/i18n';
import { Stack, useLocalSearchParams } from 'expo-router';
import { VictimHelpScreen } from '../pages/safety-help/VictimHelpScreen.jsx';

/** Victim help (Phase 15A): reachable signed in or out. */
export default function SafetyHelp() {
  const { c } = useLocalSearchParams();
  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: t('settings.safety.title') }} />
      <VictimHelpScreen conversationId={typeof c === 'string' ? c : null} />
    </>
  );
}
