// @ts-check
import { t } from '@vouch/i18n';
import { Button, Text, useTheme } from '@vouch/ui-native';
import { View } from 'react-native';

/**
 * The warning after a screenshot on iOS (Phase 15A): announced to VoiceOver, dismissed by the
 * person who took it. Only they see it.
 * @param {{ visible: boolean, dismiss: () => void }} props  From useScreenshotProtection.
 */
export function ScreenshotWarning({ visible, dismiss }) {
  const { colors, space, radius } = useTheme();
  if (!visible) return null;
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      style={{
        gap: space[2],
        margin: space[3],
        padding: space[3],
        borderRadius: radius.card,
        backgroundColor: colors.warningSoft,
      }}
    >
      <Text color={colors.warningText}>{t('safety.screenshotWarning')}</Text>
      <Button variant="secondary" title={t('common.close')} onPress={dismiss} />
    </View>
  );
}
