// @ts-check
import { t } from '@vouch/i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, FlatList, Image, Pressable, ScrollView, View } from 'react-native';
import { Defs, LinearGradient, Rect, Stop, Svg } from 'react-native-svg';
import { Text } from './components.jsx';
import { useTheme } from './theme.js';

/**
 * The Phase 25 feed kit for React Native, in step with ui-web's `feed.jsx`: tabs, story rings,
 * a swipeable image carousel, the gradient text card, a date badge, the "interested" dots, the
 * action row, the double-tap burst and the "New posts" pill.
 */

/** The five gradient pairs (the same as the web kit). */
export const GRADIENTS = Object.freeze([
  ['#DB2777', '#7C3AED'],
  ['#7C3AED', '#1D4ED8'],
  ['#BE185D', '#F59E0B'],
  ['#0F766E', '#4338CA'],
  ['#9D174D', '#312E81'],
]);

/** A deterministic gradient for a seed (a post id). @param {string} seed */
export function gradientFor(seed) {
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) % 997;
  return /** @type {readonly [string, string]} */ (
    /** @type {unknown} */ (GRADIENTS.at(hash % GRADIENTS.length))
  );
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
        borderBottomColor: colors.line,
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
            <Text weight={selected ? 700 : 500} muted={!selected}>
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * A round story button: a pink→gold ring while unseen, a muted ring once seen.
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
          borderWidth: 2.5,
          borderColor: seen ? colors.line : colors.primary,
          ...(seen ? {} : { borderTopColor: '#FFC447', borderRightColor: '#FFC447' }),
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
                backgroundColor: i === index ? colors.primary : colors.line,
              }}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/**
 * A text-only post on a gradient (deterministic for the post). Double-tap runs `onDoubleTap`.
 * `label` is what a screen reader announces (the text itself); `hint` says what a double-tap does.
 * @param {{ seed: string, label: string, hint?: string, children: import('react').ReactNode, onDoubleTap?: () => void }} props
 */
export function GradientTextCard({ seed, label, hint, children, onDoubleTap }) {
  const [from, to] = gradientFor(seed);
  const tap = useDoubleTapGesture(onDoubleTap);
  const id = `g${seed.replace(/[^a-z0-9]/gi, '').slice(0, 12)}`;
  return (
    <Pressable
      onPress={tap}
      accessibilityLabel={label}
      accessibilityHint={hint}
      style={{ minHeight: 220, justifyContent: 'center', padding: 24, overflow: 'hidden' }}
    >
      <Svg
        pointerEvents="none"
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
        width="100%"
        height="100%"
      >
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={from} />
            <Stop offset="1" stopColor={to} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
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
        borderRadius: 12,
        backgroundColor: colors.surface,
        overflow: 'hidden',
      }}
    >
      <Text
        variant="caption"
        weight={700}
        style={{ backgroundColor: colors.primary, alignSelf: 'stretch', textAlign: 'center' }}
      >
        {d.toLocaleDateString(locale, { month: 'short' }).toUpperCase()}
      </Text>
      <Text variant="h2" weight={700}>
        {String(d.getDate())}
      </Text>
    </View>
  );
}

const DOT_COLOURS = Object.freeze(['#DB2777', '#FFC447', '#7C3AED']);

/** "N interested" with a few coloured dots: never faces or names. @param {{ count: number, label: string, max?: number }} props */
export function AvatarDotStack({ count, label, max = 3 }) {
  if (count <= 0) return null;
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
              backgroundColor: DOT_COLOURS.at(i % DOT_COLOURS.length),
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
  const { colors } = useTheme();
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
      }}
    >
      <Text weight={700} color={colors.onPrimary}>
        {label ?? t('ui.feed.newPosts')}
      </Text>
    </Pressable>
  );
}
