// @ts-check
import { Image, Text as RNText, View } from 'react-native';
import {
  Circle,
  Defs,
  Line,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
  Svg,
} from 'react-native-svg';
import { useTheme } from './theme.js';

/** A few fixed stars (x and y in % of the screen, radius in px): the same sky every time. */
const STARS = Object.freeze([
  [10, 8, 1],
  [24, 15, 0.8],
  [41, 5, 1.2],
  [63, 11, 0.9],
  [78, 4, 1],
  [88, 17, 0.8],
  [16, 27, 0.7],
  [55, 22, 1],
  [93, 30, 0.9],
  [33, 36, 0.6],
  [70, 40, 0.7],
]);

/**
 * The night sky behind every screen, as on the landing page: the purple night with a violet
 * glow at the top right, a plum glow at the bottom left and a few stars. Decorative only (no
 * touches, hidden from screen readers); screens draw on top with transparent backgrounds.
 */
export function NightSky() {
  const { colors } = useTheme();
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
    >
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <RadialGradient id="skyTop" cx="85%" cy="0%" rx="80%" ry="45%">
            <Stop offset="0" stopColor="#3A1E6E" stopOpacity="1" />
            <Stop offset="1" stopColor="#3A1E6E" stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id="skyBottom" cx="0%" cy="100%" rx="70%" ry="40%">
            <Stop offset="0" stopColor="#3B1650" stopOpacity="1" />
            <Stop offset="1" stopColor="#3B1650" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={colors.background} />
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#skyTop)" />
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#skyBottom)" />
        {STARS.map(([x, y, r]) => (
          <Circle key={`${x}-${y}`} cx={`${x}%`} cy={`${y}%`} r={r} fill="#FFFFFF" opacity={0.6} />
        ))}
      </Svg>
    </View>
  );
}

/** Bulb positions along the string (x in a 390-wide box). */
const BULBS = Object.freeze([18, 52, 86, 120, 154, 188, 222, 256, 290, 324, 358]);

/**
 * A string of fairy lights with two small lanterns across the top of a screen (the landing
 * page's campus at night). Decorative only; place it first inside a screen so content sits on
 * top. `height` is the strip's height in px.
 * @param {{ height?: number }} props
 */
export function FairyLights({ height = 64 }) {
  const { colors } = useTheme();
  const y = (/** @type {number} */ x, /** @type {number} */ k) =>
    8 + Math.sin((x / 390) * Math.PI * 1.6) * 22 + (k % 2) * 3 + 4;
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: 'absolute', top: 0, left: 0, right: 0, height }}
    >
      <Svg width="100%" height={height} viewBox="0 0 390 70" preserveAspectRatio="none">
        <Path
          d="M-5 8 Q 100 48 195 22 T 395 14"
          fill="none"
          stroke="rgba(255,220,150,0.35)"
          strokeWidth={1}
        />
        {BULBS.map((x, k) => (
          <Circle key={`g${x}`} cx={x} cy={y(x, k)} r={7} fill={colors.accent} opacity={0.18} />
        ))}
        {BULBS.map((x, k) => (
          <Circle key={`b${x}`} cx={x} cy={y(x, k)} r={2.6} fill="#FFD36B" />
        ))}
        <Line x1={300} y1={18} x2={300} y2={28} stroke="rgba(255,220,150,0.5)" />
        <Circle cx={300} cy={38} r={14} fill="#FF963C" opacity={0.18} />
        <Rect x={293} y={28} width={14} height={20} rx={6} fill="#FF8A3D" />
        <Line x1={70} y1={26} x2={70} y2={34} stroke="rgba(255,220,150,0.5)" />
        <Circle cx={70} cy={42} r={12} fill="#FF5D8F" opacity={0.2} />
        <Rect x={64} y={34} width={12} height={17} rx={5} fill="#FF5D8F" />
      </Svg>
    </View>
  );
}

/**
 * A gold outlined pill ("Only for verified college students"), as on the landing page.
 * @param {{ children: string }} props
 */
export function GoldPill({ children }) {
  const { colors, radius: r, space: sp, font } = useTheme();
  return (
    <View
      style={{
        alignSelf: 'flex-start',
        paddingVertical: 6,
        paddingHorizontal: sp[3],
        borderRadius: r.pill,
        borderWidth: 1,
        borderColor: 'rgba(255, 196, 71, 0.55)',
        backgroundColor: 'rgba(255, 196, 71, 0.1)',
      }}
    >
      <RNText style={{ ...font('caption', 600), color: colors.accent }}>{children}</RNText>
    </View>
  );
}

/**
 * A picture that fades into the night at the bottom (the top of the sign-in screen and the match
 * moment). `source` is a bundled image; `alt` describes it for screen readers.
 * @param {{ source: import('react-native').ImageSourcePropType, alt: string, height: number, focus?: 'top' | 'center' }} props
 */
export function FadedArt({ source, alt, height, focus = 'center' }) {
  const { colors } = useTheme();
  return (
    <View style={{ height, overflow: 'hidden' }}>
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
      <View
        pointerEvents="none"
        style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: height * 0.5 }}
      >
        <Svg width="100%" height="100%" preserveAspectRatio="none">
          <Defs>
            <LinearGradient id="artFade" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.background} stopOpacity="0" />
              <Stop offset="1" stopColor={colors.background} stopOpacity="1" />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill="url(#artFade)" />
        </Svg>
      </View>
    </View>
  );
}
