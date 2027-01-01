// @ts-check
import { mainPhotoProblem, MIN_PHOTOS, photosChecking } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import {
  Badge,
  Button,
  Camera,
  Card,
  Dices,
  GraduationCap,
  Icon,
  Text,
  useTheme,
} from '@vouch/ui-native';
import { useRouter } from 'expo-router';
import { View } from 'react-native';

/**
 * Phase 33 (Stage 2): what the photo check means right now, in one line. Null when there is
 * nothing to say.
 * @param {{ profile: import('@vouch/features-core').OwnProfile }} props
 */
export function PhotoCheckNotice({ profile }) {
  const { colors, space } = useTheme();
  const problem = mainPhotoProblem(profile);
  const live = profile.photos.filter((p) => p.status !== 'rejected').length;
  const rejected = profile.photos.some((p) => p.status === 'rejected');
  const warn = problem
    ? t(problem === 'none' ? 'simple.photos.main.none' : 'simple.photos.main.many')
    : rejected && live < MIN_PHOTOS
      ? t('simple.photos.rejected')
      : null;
  if (warn) {
    return (
      <Text
        accessibilityRole="alert"
        color={colors.warningText}
        style={{ marginVertical: space[2] }}
      >
        {warn}
      </Text>
    );
  }
  if (photosChecking(profile) === 0) return null;
  return (
    <View
      accessibilityRole="summary"
      style={{
        flexDirection: 'row',
        gap: space[2],
        padding: space[3],
        marginVertical: space[2],
        borderRadius: 12,
        backgroundColor: colors.primarySoft,
      }}
    >
      <Icon icon={Camera} size={18} />
      <View style={{ flex: 1 }}>
        <Text weight={600}>{t('simple.photos.checking.title')}</Text>
        <Text variant="caption" muted>
          {t('simple.photos.checking.body')}
        </Text>
      </View>
    </View>
  );
}

const EXAMPLES = /** @type {const} */ ([
  { icon: Camera, interests: 'simple.example.one.interests', prompt: 'simple.example.one.prompt' },
  { icon: Dices, interests: 'simple.example.two.interests', prompt: 'simple.example.two.prompt' },
  {
    icon: GraduationCap,
    interests: 'simple.example.three.interests',
    prompt: 'simple.example.three.prompt',
  },
]);

/** Phase 33: three illustrated example cards, each marked "Example" (no real or fake people). */
export function ExampleCards() {
  const { colors, space } = useTheme();
  return (
    <View style={{ gap: space[3] }}>
      {EXAMPLES.map((example) => (
        <View key={example.prompt} accessible accessibilityLabel={t('simple.example.label')}>
          <Card>
            <View
              style={{
                height: 120,
                borderRadius: 12,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: colors.primarySoft,
                marginBottom: space[2],
              }}
            >
              <Icon icon={example.icon} size={44} color={colors.primary} />
            </View>
            <Badge tone="accent">{t('simple.example.badge')}</Badge>
            <Text weight={600} style={{ marginTop: space[2] }}>
              {t(example.interests)}
            </Text>
            <Text muted>{t(example.prompt)}</Text>
          </Card>
        </View>
      ))}
    </View>
  );
}

/**
 * Phase 33 (`onboarding.simple.v1`): Discover while the profile waits for 2 approved photos.
 * @param {{ profile: import('@vouch/features-core').OwnProfile }} props
 */
export function PhotoCheckPanel({ profile }) {
  const { space } = useTheme();
  const router = useRouter();
  return (
    <View style={{ padding: space[4], gap: space[3] }}>
      <Text variant="h2" accessibilityRole="header">
        {t('simple.discover.waiting.title')}
      </Text>
      <PhotoCheckNotice profile={profile} />
      <Text>{t('simple.discover.waiting.body')}</Text>
      <Button title={t('simple.discover.photos')} onPress={() => router.push('/profile')} />
      <ExampleCards />
    </View>
  );
}
