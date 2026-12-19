// @ts-check
import { useGossipName, useSlotItems } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { icons, Text, useTheme } from '@vouch/ui-native';
import { useRouter } from 'expo-router';
import { Pressable, ScrollView } from 'react-native';

/** Phase 28 (D2): Radar, Gossip, Events and Search open from this row, not the tab bar. */
export const CAMPUS_TABS = new Set(['radar', 'gossip', 'events', 'search']);

const ICONS = new Map([
  ['radar', icons.radar],
  ['gossip', icons.gossip],
  ['events', icons.events],
  ['search', icons.search],
]);

/** A row of quiet pill links under the Feed header (flag-filtered via `home.tabs`). */
export function CampusRow() {
  const tabs = useSlotItems('home.tabs').filter((tab) => CAMPUS_TABS.has(tab.id));
  const gossipName = useGossipName();
  const router = useRouter();
  const { colors, space, radius, icon, minTouchTarget } = useTheme();
  if (tabs.length === 0) return null;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityLabel={t('nav.campus')}
      contentContainerStyle={{ gap: space[2], paddingVertical: space[1] }}
    >
      {tabs.map((tab) => {
        const Glyph = ICONS.get(tab.id) ?? icons.search;
        const label =
          tab.id === 'gossip' ? gossipName : t(/** @type {any} */ (tab.props?.labelKey));
        return (
          <Pressable
            key={tab.id}
            accessibilityRole="link"
            accessibilityLabel={label}
            onPress={() => router.push(/** @type {any} */ (`/${tab.id}`))}
            style={{
              minHeight: minTouchTarget,
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[1],
              paddingHorizontal: space[3],
              borderRadius: radius.pill,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.surface,
            }}
          >
            <Glyph
              size={icon.sizes.sm}
              color={colors.primaryText}
              strokeWidth={icon.strokeWidth}
              absoluteStrokeWidth={icon.absolute}
            />
            <Text variant="caption" style={{ color: colors.text }}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
