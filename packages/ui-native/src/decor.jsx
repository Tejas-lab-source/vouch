// @ts-check
import { Image, Text as RNText, View } from 'react-native';
import { useTheme } from './theme.js';

/*
 * Phase 28 (Burgundy & Paper): the night-sky decor is gone. These exports keep their names and
 * props so screens compile unchanged, but draw flat, quiet surfaces: no gradients, glows,
 * stars or coloured light.
 */

/**
 * The page background behind every screen: a flat fill in the theme's background colour.
 * Decorative only (no touches, hidden from screen readers).
 */
export function NightSky() {
  const { colors } = useTheme();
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
        backgroundColor: colors.background,
      }}
    />
  );
}

/**
 * Formerly a string of fairy lights across the top of a screen. Removed in the redesign; kept as
 * an empty, zero-size element so existing screens need no change.
 * @param {{ height?: number }} _props
 */
export function FairyLights(_props) {
  return null;
}

/**
 * A small outlined pill ("Only for verified college students") in quiet burgundy.
 * @param {{ children: string }} props
 */
export function GoldPill({ children }) {
  const { colors, radius: r, space: sp, font } = useTheme();
  return (
    <View
      style={{
        alignSelf: 'flex-start',
        paddingVertical: 4,
        paddingHorizontal: sp[3],
        borderRadius: r.pill,
        backgroundColor: colors.primarySoft,
      }}
    >
      <RNText style={{ ...font('caption', 600), color: colors.primaryText }}>{children}</RNText>
    </View>
  );
}

/**
 * A picture in a framed card (the top of the sign-in screen and the match moment). `source` is
 * a bundled image; `alt` describes it for screen readers.
 * @param {{ source: import('react-native').ImageSourcePropType, alt: string, height: number, focus?: 'top' | 'center' }} props
 */
export function FadedArt({ source, alt, height, focus = 'center' }) {
  const { colors, radius: r } = useTheme();
  return (
    <View
      style={{
        height,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: colors.borderSubtle,
        borderRadius: r.card,
        backgroundColor: colors.surfaceMuted,
      }}
    >
      <Image
        source={source}
        accessibilityLabel={alt}
        resizeMode="cover"
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: focus === 'top' ? 0 : undefined,
          width: '100%',
          height: '100%',
        }}
      />
    </View>
  );
}
