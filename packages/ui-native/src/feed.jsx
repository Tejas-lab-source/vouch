// @ts-check
import { t } from '@vouch/i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, FlatList, Image, Pressable, ScrollView, View } from 'react-native';
import { Text } from './components.jsx';
import { useTheme } from './theme.js';

/**
 * The Phase 25 feed kit for React Native, in step with ui-web's `feed.jsx`: tabs, story rings,
 * a swipeable image carousel, the tinted text card, a date badge, the "interested" dots, the
 * action row, the double-tap burst and the "New posts" pill.
 */

/**
 * The five quiet tints for text posts (theme colour keys; the same order as the web kit's
 * `v-gradient-card--n`). The name is kept from the old gradient cards.
 * @type {readonly ('primarySoft' | 'surfaceMuted' | 'warningSoft' | 'successSoft' | 'infoSoft')[]}
 */
export const GRADIENTS = Object.freeze([
  'primarySoft',
  'surfaceMuted',
  'warningSoft',
  'successSoft',
  'infoSoft',
]);

/** A deterministic tint key for a seed (a post id). @param {string} seed */
export function gradientFor(seed) {
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) % 997;
  return GRADIENTS.at(hash % GRADIENTS.length) ?? 'surfaceMuted';
}

/** True when the person asked for less motion (checked once per mount). */
export function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo?.isReduceMotionEnabled?.()
      .then((on) => {
        if (live) setReduced(on);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return reduced;
}

/**
 * A horizontal tab row (role tablist; each tab says whether it is selected).
 * @param {{ label: string, value: string, tabs: { id: string, label: string }[], onChange: (id: string) => void }} props
 */
export function FeedTabs({ label, value, tabs, onChange }) {
  const { colors, space } = useTheme();
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={label}
      style={{
        flexDirection: 'row',
        borderBottomWidth: 1,
        borderBottomColor: colors.borderSubtle,
        backgroundColor: colors.background,
      }}
    >
      {tabs.map((tab) => {
        const selected = tab.id === value;
        return (
          <Pressable
            key={tab.id}
            accessibilityRole="tab"
            accessibilityLabel={tab.label}
            accessibilityState={{ selected }}
            onPress={() => onChange(tab.id)}
            style={{
              flex: 1,
              minHeight: 44,
              alignItems: 'center',
              justifyContent: 'center',
              paddingVertical: space[2],
              borderBottomWidth: 2,
              borderBottomColor: selected ? colors.primary : 'transparent',
            }}
          >
            <Text variant="label" weight={600} muted={!selected}>
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * A round story button: a burgundy ring while unseen, a muted ring once seen.
 * @param {{ label: string, seen: boolean, onOpen: () => void, children: import('react').ReactNode }} props
 */
export function StoryRing({ label, seen, onOpen, children }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={seen ? label : t('ui.story.unseen', { label })}
      onPress={onOpen}
      style={{ width: 76, alignItems: 'center', gap: 4 }}
    >
      <View
        style={{
          width: 68,
          height: 68,
          borderRadius: 34,
          padding: 3,
          borderWidth: 2,
          borderColor: seen ? colors.borderSubtle : colors.primary,
        }}
      >
        <View
          style={{
            flex: 1,
            borderRadius: 30,
            overflow: 'hidden',
            backgroundColor: colors.surfaceMuted,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {children}
        </View>
      </View>
      <Text variant="caption" numberOfLines={1} accessibilityElementsHidden>
        {label}
      </Text>
    </Pressable>
  );
}

/** @param {{ label: string, children: import('react').ReactNode }} props */
export function StoriesRow({ label, children }) {
  const { space } = useTheme();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityLabel={label}
      contentContainerStyle={{ gap: space[2], paddingVertical: space[2] }}
    >
      {children}
    </ScrollView>
  );
}

/**
 * A swipeable image carousel with page dots; the height follows the first image's aspect ratio
 * (clamped to 4:5–5:4) and the dominant colour (`color`) fills the space while loading. `renderImage`
 * lets the app use expo-image.
 * @param {{ images: { src400: string, src1080: string, alt: string, width?: number | null, height?: number | null, color?: string | null }[], label: string, onDoubleTap?: () => void, renderImage?: (image: any, size: { width: number, height: number }) => import('react').ReactNode }} props
 */
export function Carousel({ images, label, onDoubleTap, renderImage }) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const tap = useDoubleTapGesture(onDoubleTap);
  const first = images[0];
  if (!first) return null;
  const ratio =
    first.width && first.height ? Math.min(1.25, Math.max(0.8, first.width / first.height)) : 1;
  const size = { width, height: width > 0 ? width / ratio : 0 };
  return (
    <View
      accessibilityLabel={label}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ backgroundColor: first.color ?? colors.surfaceMuted }}
    >
      <FlatList
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        data={images}
        keyExtractor={(image, i) => `${image.src400}-${i}`}
        onMomentumScrollEnd={(e) =>
          width > 0 && setIndex(Math.round(e.nativeEvent.contentOffset.x / width))
        }
        renderItem={({ item, index: i }) => (
          <Pressable
            accessibilityRole="image"
            accessibilityLabel={`${item.alt} (${t('ui.carousel.slide', { n: i + 1, total: images.length })})`}
            onPress={tap}
            style={size}
          >
            {renderImage ? (
              renderImage(item, size)
            ) : (
              <Image
                source={{ uri: item.src1080 }}
                style={size}
                resizeMode="cover"
                accessible={false}
              />
            )}
          </Pressable>
        )}
      />
      {images.length > 1 ? (
        <View
          accessibilityElementsHidden
          style={{ flexDirection: 'row', justifyContent: 'center', gap: 4, paddingVertical: 6 }}
        >
          {images.map((image, i) => (
            <View
              key={`${image.src400}-dot-${i}`}
              style={{
                width: 6,
                height: 6,
                borderRadius: 3,
                backgroundColor: i === index ? colors.primary : colors.borderSubtle,
              }}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/**
 * A text-only post on a quiet tinted card (deterministic for the post). Double-tap runs `onDoubleTap`.
 * `label` is what a screen reader announces (the text itself); `hint` says what a double-tap does.
 * @param {{ seed: string, label: string, hint?: string, children: import('react').ReactNode, onDoubleTap?: () => void }} props
 */
export function GradientTextCard({ seed, label, hint, children, onDoubleTap }) {
  const { colors, radius: r } = useTheme();
  const tap = useDoubleTapGesture(onDoubleTap);
  return (
    <Pressable
      onPress={tap}
      accessibilityLabel={label}
      accessibilityHint={hint}
      style={{
        minHeight: 220,
        justifyContent: 'center',
        padding: 24,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: colors.borderSubtle,
        borderRadius: r.card,
        backgroundColor: colors[gradientFor(seed)],
      }}
    >
      {children}
    </Pressable>
  );
}

/** A calendar-style date badge ("DEC / 14"). @param {{ date: string, locale?: string }} props */
export function DateBadge({ date, locale }) {
  const { colors } = useTheme();
  const d = new Date(date);
  return (
    <View
      accessible
      accessibilityLabel={d.toLocaleDateString(locale, { dateStyle: 'full' })}
      style={{
        width: 64,
        alignItems: 'center',
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.borderSubtle,
        backgroundColor: colors.surface,
        overflow: 'hidden',
      }}
    >
      <Text
        variant="caption"
        weight={600}
        color={colors.onPrimary}
        style={{ backgroundColor: colors.primary, alignSelf: 'stretch', textAlign: 'center' }}
      >
        {d.toLocaleDateString(locale, { month: 'short' }).toUpperCase()}
      </Text>
      <Text variant="h3">{String(d.getDate())}</Text>
    </View>
  );
}

/** "N interested" with a few coloured dots: never faces or names. @param {{ count: number, label: string, max?: number }} props */
export function AvatarDotStack({ count, label, max = 3 }) {
  const { colors } = useTheme();
  if (count <= 0) return null;
  const dots = [colors.primary, colors.textSubtle, colors.border];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View accessibilityElementsHidden style={{ flexDirection: 'row' }}>
        {Array.from({ length: Math.min(max, count) }, (_, i) => (
          <View
            key={i}
            style={{
              width: 14,
              height: 14,
              borderRadius: 7,
              marginLeft: i === 0 ? 0 : -4,
              borderWidth: 2,
              borderColor: colors.background,
              backgroundColor: dots.at(i % dots.length),
            }}
          />
        ))}
      </View>
      <Text variant="caption" muted>
        {label}
      </Text>
    </View>
  );
}

/** The icon action row under a card; `end` sits on the right (Save). @param {{ children: import('react').ReactNode, end?: import('react').ReactNode, label: string }} props */
export function ActionBar({ children, end, label }) {
  return (
    <View
      accessibilityLabel={label}
      style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>{children}</View>
      {end ?? null}
    </View>
  );
}

/** The double-tap burst, hidden from screen readers and skipped under reduced motion. @param {{ show: boolean, symbol?: string }} props */
export function Burst({ show, symbol = '♥' }) {
  const reduced = useReducedMotion();
  if (!show || reduced) return null;
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ fontSize: 72, lineHeight: 84 }}>{symbol}</Text>
    </View>
  );
}

/** Two presses within this many ms make a double-tap. */
export const DOUBLE_TAP_MS = 300;

/**
 * A press handler that calls `action` on the second press within {@link DOUBLE_TAP_MS}.
 * @param {(() => void) | undefined} action
 * @param {() => number} [now]
 */
export function useDoubleTapGesture(action, now = Date.now) {
  const last = useRef(0);
  return useCallback(() => {
    const at = now();
    if (action && at - last.current < DOUBLE_TAP_MS) {
      last.current = 0;
      action();
    } else {
      last.current = at;
    }
  }, [action, now]);
}

/**
 * Burst state for a double-tap: `trigger()` runs the action and shows the burst for 700 ms.
 * @param {() => void} action
 */
export function useBurst(action) {
  const [burst, setBurst] = useState(false);
  useEffect(() => {
    if (!burst) return undefined;
    const timer = setTimeout(() => setBurst(false), 700);
    return () => clearTimeout(timer);
  }, [burst]);
  const trigger = useCallback(() => {
    action();
    setBurst(true);
  }, [action]);
  return { burst, trigger };
}

/** "New posts ↑". @param {{ show: boolean, onPress: () => void, label?: string }} props */
export function NewPostsPill({ show, onPress, label }) {
  const { colors, shadow } = useTheme();
  if (!show) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? t('ui.feed.newPosts')}
      onPress={onPress}
      style={{
        position: 'absolute',
        top: 8,
        alignSelf: 'center',
        zIndex: 2,
        paddingHorizontal: 16,
        paddingVertical: 8,
        borderRadius: 999,
        backgroundColor: colors.primary,
        ...shadow.modal,
      }}
    >
      <Text weight={600} color={colors.onPrimary}>
        {label ?? t('ui.feed.newPosts')}
      </Text>
    </Pressable>
  );
}
