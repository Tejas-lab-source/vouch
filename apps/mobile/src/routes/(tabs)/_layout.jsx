// @ts-check
import {
  useConfig,
  useFlags,
  useGossipName,
  useOnboarding,
  useSession,
  useSlotItems,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { font, Heart, icons, Skeleton, useTheme } from '@vouch/ui-native';
import { Redirect, Tabs } from 'expo-router';
import { NotificationTaps } from '../../app/NotificationTaps.jsx';
import { MatchMomentProvider } from '../../features/match-moment/MatchMoment.jsx';
import { CampusGate } from '../../features/campus/CampusGate.jsx';
import { NoticeConsentGate } from '../../features/notice-consent/NoticeConsentGate.jsx';

/**
 * The signed-in tab bar, from the `home.tabs` slot (flag-filtered), once onboarding is done.
 * Routes stay thin: the match moment and screens come from features and pages.
 */
export default function TabsLayout() {
  const { signedIn } = useSession();
  if (!signedIn) return <Redirect href="/sign-in" />;
  return <OnboardedTabs />;
}

/** Tab icons by tab id, by meaning (ICONS.md): Discover is the compass, the heart is only Like. */
const TAB_ICONS = new Map([
  ['index', icons.discover],
  ['feed', icons.feed],
  ['search', icons.search],
  ['radar', icons.radar],
  ['gossip', icons.gossip],
  ['events', icons.events],
  ['matches', icons.matches],
  ['chats', icons.chats],
  ['profile', icons.profile],
]);

function OnboardedTabs() {
  const onboarding = useOnboarding();
  const config = useConfig();
  const flags = useFlags();
  const tabs = useSlotItems('home.tabs');
  const gossipName = useGossipName();
  const { colors, icon, shadow } = useTheme();
  if (
    onboarding.isLoading ||
    (!onboarding.step && !onboarding.isError) ||
    (config.isLoading && onboarding.step !== 'done')
  )
    return <Skeleton height={32} />;
  // Phase 15A, Path 2: an account waiting for review finishes its steps first.
  if (
    /** @type {{ code?: string } | null} */ (onboarding.error)?.code === 'ACCOUNT_PENDING_REVIEW'
  ) {
    return <Redirect href="/verify" />;
  }
  // Phase 24 (D6): with onboarding.v2 a pending profile may use the tabs; Discover shows the
  // completion hub and the server refuses what a pending profile cannot do.
  const v2 = flags['onboarding.v2'] === true && onboarding.step !== 'upgrade';
  if (onboarding.step && onboarding.step !== 'done' && !v2) return <Redirect href="/onboarding" />;
  const visible = new Set(tabs.map((tab) => tab.id));
  return (
    <MatchMomentProvider>
      <NotificationTaps />
      <NoticeConsentGate />
      <CampusGate />
      <Tabs
        screenOptions={{
          // The landing page's lights: the active tab is gold on a dark glass bar.
          tabBarActiveTintColor: colors.accent,
          tabBarInactiveTintColor: colors.textMuted,
          tabBarStyle: {
            backgroundColor: 'rgba(26, 15, 53, 0.94)',
            borderTopColor: colors.line,
            height: 64,
            paddingTop: 6,
            ...shadow.card,
          },
          tabBarLabelStyle: { fontFamily: font('caption').fontFamily, fontSize: 12 },
          headerShown: false,
        }}
      >
        {[
          'index',
          'feed',
          'radar',
          'search',
          'events',
          'gossip',
          'matches',
          'chats',
          'profile',
        ].map((name) => {
          const tab = tabs.find((item) => item.id === name);
          const Glyph = TAB_ICONS.get(name) ?? Heart;
          return (
            <Tabs.Screen
              key={name}
              name={name}
              options={{
                title: tab
                  ? name === 'gossip'
                    ? gossipName
                    : t(/** @type {any} */ (tab.props?.labelKey))
                  : name,
                href: visible.has(name) ? undefined : null,
                tabBarIcon: ({ color }) => (
                  <Glyph
                    size={icon.sizes.md}
                    color={color}
                    strokeWidth={icon.strokeWidth}
                    absoluteStrokeWidth={icon.absolute}
                  />
                ),
              }}
            />
          );
        })}
      </Tabs>
    </MatchMomentProvider>
  );
}
