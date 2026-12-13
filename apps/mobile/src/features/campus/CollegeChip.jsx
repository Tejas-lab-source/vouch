// @ts-check
import { useMyCampus } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Text, useTheme } from '@vouch/ui-native';
import { useRouter } from 'expo-router';
import { Pressable } from 'react-native';

/**
 * Phase 26 (stage B): the "🎓 Your College → JIIT · Sector 62" chip. Opens the College Hub.
 * Shown only while `college_hub.v1` is on (night theme: gold outline on the dark sky).
 */
export function CollegeChip() {
  const campus = useMyCampus();
  const router = useRouter();
  const { colors, minTouchTarget, radius, space } = useTheme();
  const label = campus.data?.label;
  if (!label) return null;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${t('college.chip.label')}: ${label}`}
      onPress={() => router.push('/college')}
      style={{
        alignSelf: 'flex-start',
        minHeight: minTouchTarget,
        justifyContent: 'center',
        paddingHorizontal: space[3],
        borderRadius: radius.pill,
        borderWidth: 1,
        borderColor: colors.accent,
        backgroundColor: colors.accentSoft,
      }}
    >
      <Text numberOfLines={1}>
        🎓 {t('college.chip.label')} → <Text weight={600}>{label}</Text>
      </Text>
    </Pressable>
  );
}
