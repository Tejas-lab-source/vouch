// @ts-check
import { useMyCampus } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { GraduationCap, Icon, Text, useTheme } from '@vouch/ui-native';
import { useRouter } from 'expo-router';
import { Pressable } from 'react-native';

/**
 * Phase 26 (stage B): the "Your College → JIIT · Sector 62" chip. Opens the College Hub.
 * Shown only while `college_hub.v1` is on. Phase 28: a muted pill with the graduation-cap icon.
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
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[2],
        paddingHorizontal: space[3],
        borderRadius: radius.pill,
        backgroundColor: colors.surfaceMuted,
      }}
    >
      <Icon icon={GraduationCap} size={16} />
      <Text numberOfLines={1} style={{ fontSize: 13 }} color={colors.textMuted} weight={500}>
        {t('college.chip.label')} → <Text weight={600}>{label}</Text>
      </Text>
    </Pressable>
  );
}
