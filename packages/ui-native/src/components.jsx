// @ts-check
import { t } from '@vouch/i18n';
import { wordmark } from '@vouch/ui-tokens';
import { BadgeCheck, CircleCheck, CircleX, Clock, X as XIcon } from 'lucide-react-native';
import { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal as RNModal,
  Pressable,
  Text as RNText,
  TextInput,
  View,
} from 'react-native';
import { Path, Svg } from 'react-native-svg';
import { useTheme } from './theme.js';

/**
 * React Native components on the same tokens as the web kit (design update: Direction E,
 * docs/design/design-system.md). Every control is at least 44 pt, exposes an accessibility
 * role and state, and reads its colours, fonts and shadows from the theme.
 */

/**
 * Text in a type style (`h1`, `h2`, `h3`, `body`, `small`, `label`, `caption`), in the theme's
 * text colour unless `color` is given. Headings are announced as headers.
 * @param {import('react-native').TextProps & { variant?: 'h1' | 'h2' | 'h3' | 'body' | 'small' | 'label' | 'caption', color?: string, muted?: boolean, weight?: 400 | 500 | 600 | 700 }} props
 */
export function Text({ variant = 'body', color, muted = false, weight, style, ...rest }) {
  const { colors, font } = useTheme();
  const heading = variant === 'h1' || variant === 'h2' || variant === 'h3';
  return (
    <RNText
      accessibilityRole={heading ? 'header' : rest.accessibilityRole}
      style={[
        font(variant, weight),
        { color: color ?? (muted ? colors.textMuted : colors.text) },
        style,
      ]}
      {...rest}
    />
  );
}

/**
 * A Lucide icon: 1.5 px absolute stroke, sizes 16 / 20 / 24 / 28 (`icon.sizes`), default colour
 * `textMuted`; hidden from screen readers.
 * @param {{ icon: import('react').ComponentType<any>, size?: number, color?: string }} props
 */
export function Icon({ icon: Glyph, size, color }) {
  const { colors, icon } = useTheme();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Glyph
        size={size ?? icon.sizes.sm}
        color={color ?? colors.textMuted}
        strokeWidth={icon.strokeWidth}
        absoluteStrokeWidth={icon.absolute}
      />
    </View>
  );
}

/**
 * The button colours per variant and state (normal, pressed, disabled).
 * @param {import('./theme.js').NativeTheme['colors']} c
 * @param {'primary' | 'secondary' | 'danger' | 'ghost'} variant
 * @param {boolean} pressed
 * @param {boolean} disabled
 */
function buttonColours(c, variant, pressed, disabled) {
  if (variant === 'primary') {
    return {
      bg: disabled ? c.primaryDisabled : pressed ? c.primaryPressed : c.primary,
      fg: c.onPrimary,
      border: 'transparent',
    };
  }
  if (variant === 'danger') {
    return { bg: pressed ? c.dangerPressed : c.danger, fg: c.onDanger, border: 'transparent' };
  }
  if (variant === 'secondary') {
    // An outline button on the surface.
    return { bg: pressed ? c.surfaceMuted : c.surface, fg: c.text, border: c.border };
  }
  return { bg: pressed ? c.primarySoft : 'transparent', fg: c.primaryText, border: 'transparent' };
}

/**
 * @param {{ title: string, onPress?: () => void, variant?: 'primary' | 'secondary' | 'danger' | 'ghost', loading?: boolean, disabled?: boolean, testID?: string, accessibilityLabel?: string, icon?: import('react').ComponentType<any>, block?: boolean, compact?: boolean, selected?: boolean, locked?: boolean }} props
 *   `accessibilityLabel` names icon-like buttons for screen readers; `icon` is a Lucide icon
 *   before the title (decorative); `compact` is a smaller ghost-style row action. `selected`
 *   marks a toggle that is on; `locked` reads as disabled but still takes presses (to explain
 *   why, as for a pending profile).
 */
export function Button({
  title,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  testID,
  accessibilityLabel,
  icon,
  block = false,
  compact = false,
  selected,
  locked = false,
}) {
  const { colors, radius: r, minTouchTarget, space: sp, font } = useTheme();
  const inactive = disabled || loading;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{
        disabled: inactive || locked,
        busy: loading,
        ...(selected === undefined ? {} : { selected }),
      }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => {
        const c = buttonColours(colors, variant, pressed, inactive);
        return {
          minHeight: minTouchTarget,
          minWidth: minTouchTarget,
          paddingHorizontal: compact ? sp[3] : 18,
          ...(icon && !compact ? { paddingLeft: 14 } : {}),
          borderRadius: r.button,
          backgroundColor: c.bg,
          borderWidth: variant === 'secondary' ? 1 : 0,
          borderColor: c.border,
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'row',
          gap: sp[2],
          alignSelf: block ? 'stretch' : undefined,
          opacity: locked || (inactive && variant !== 'primary') ? 0.5 : 1,
        };
      }}
    >
      {({ pressed }) => {
        const c = buttonColours(colors, variant, pressed, inactive);
        return (
          <>
            {loading ? (
              <ActivityIndicator color={c.fg} />
            ) : icon ? (
              <Icon icon={icon} size={20} color={c.fg} />
            ) : null}
            <RNText
              style={{
                ...font('label'),
                color: c.fg,
                opacity: inactive && variant === 'primary' ? 0.7 : 1,
              }}
            >
              {title}
            </RNText>
          </>
        );
      }}
    </Pressable>
  );
}

/**
 * A round icon-only button (the deck's Pass and Like). `label` names it for screen readers.
 * @param {{ icon: import('react').ComponentType<any>, label: string, onPress?: () => void, variant?: 'primary' | 'secondary' | 'ghost', size?: 'md' | 'lg', disabled?: boolean }} props
 */
export function IconButton({ icon, label, onPress, variant = 'ghost', size = 'md', disabled }) {
  const { colors } = useTheme();
  // Like / Pass 64; other round buttons 48; ghost icon buttons 44 (the touch target).
  const box = size === 'lg' ? 64 : variant === 'ghost' ? 44 : 48;
  const fg = variant === 'primary' ? colors.onPrimary : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => ({
        width: box,
        height: box,
        borderRadius: box / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor:
          variant === 'primary'
            ? pressed
              ? colors.primaryPressed
              : colors.primary
            : variant === 'secondary'
              ? pressed
                ? colors.surfaceMuted
                : colors.surface
              : pressed
                ? colors.surfaceMuted
                : 'transparent',
        borderWidth: variant === 'secondary' ? 1.5 : 0,
        borderColor: colors.border,
        opacity: disabled ? 0.5 : 1,
      })}
    >
      <Icon icon={icon} size={size === 'lg' ? 28 : 24} color={fg} />
    </Pressable>
  );
}

/** @param {{ label: string, error?: string | null, hint?: string } & import('react-native').TextInputProps} props */
export function Input({ label, error, hint, style, ...rest }) {
  const { colors, radius: r, space: sp, font } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ marginBottom: sp[4] }}>
      <RNText style={{ ...font('label'), fontSize: 13, color: colors.text, marginBottom: sp[2] }}>
        {label}
      </RNText>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={hint}
        placeholderTextColor={colors.textSubtle}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[
          {
            ...font('body'),
            minHeight: 44,
            paddingHorizontal: sp[3],
            paddingVertical: sp[2],
            borderWidth: focused ? 2 : 1,
            borderRadius: r.input,
            borderColor: error ? colors.dangerText : focused ? colors.primaryStrong : colors.border,
            color: colors.text,
            backgroundColor: colors.surface,
          },
          style,
        ]}
        {...rest}
      />
      {hint ? (
        <RNText style={{ ...font('caption'), color: colors.textMuted, marginTop: sp[1] }}>
          {hint}
        </RNText>
      ) : null}
      {error ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: sp[1], marginTop: sp[1] }}>
          <Icon icon={CircleX} size={16} color={colors.dangerText} />
          <RNText
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            style={{ ...font('caption', 600), color: colors.dangerText, flex: 1 }}
          >
            {error}
          </RNText>
        </View>
      ) : null}
    </View>
  );
}

/**
 * The code in typed or pasted text: a run of `length` digits when there is one, otherwise the
 * digits typed so far. Phase 33.
 * @param {string} text @param {number} length
 */
export function codeFrom(text, length) {
  const digits = text.replace(/\s+/g, '');
  // A run of exactly `length` digits (the code in a pasted sentence), else every digit typed.
  for (const match of digits.matchAll(/\d+/g)) {
    if (match[0].length === length) return match[0];
  }
  return text.replace(/\D/g, '').slice(0, length);
}

/**
 * The six-digit code: one numeric field (platform one-time-code autofill, one announcement)
 * drawn as six boxes.
 * @param {{ label: string, value: string, onChange: (value: string) => void, length?: number, error?: string | null }} props
 */
export function OtpInput({ label, value, onChange, length = 6, error }) {
  const { colors, radius: r, space: sp, font } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ marginBottom: sp[4] }}>
      <RNText style={{ ...font('label'), fontSize: 13, color: colors.text, marginBottom: sp[2] }}>
        {label}
      </RNText>
      {/* The real field lies over the boxes, so a tap anywhere on them focuses it. */}
      <View style={{ flexDirection: 'row', gap: sp[2], justifyContent: 'center' }}>
        {Array.from({ length }, (_, i) => {
          const active = focused && i === Math.min(value.length, length - 1);
          return (
            <View
              key={i}
              style={{
                flex: 1,
                maxWidth: 48,
                height: 56,
                borderRadius: r.input,
                borderWidth: active ? 2 : 1,
                borderColor: error
                  ? colors.dangerText
                  : active
                    ? colors.primaryStrong
                    : colors.border,
                backgroundColor: colors.surface,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <RNText style={{ ...font('h2', 600), fontSize: 22, color: colors.text }}>
                {value.charAt(i)}
              </RNText>
            </View>
          );
        })}
        <TextInput
          accessibilityLabel={label}
          value={value}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          caretHidden
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          // Phase 33: no length cap on the field itself, so pasting a whole line from the email
          // ("Your code is 123456") still works: the first run of six digits is used.
          onChangeText={(text) => onChange(codeFrom(text, length))}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            opacity: 0.02,
            color: 'transparent',
          }}
        />
      </View>
      {error ? (
        <RNText
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={{ ...font('caption', 600), color: colors.dangerText, marginTop: sp[1] }}
        >
          {error}
        </RNText>
      ) : null}
    </View>
  );
}

/** @param {{ uri?: string | null, alt: string, name?: string, size?: number, ring?: boolean }} props */
export function Avatar({ uri, alt, name = '', size = 48, ring = false }) {
  const { colors, font } = useTheme();
  const initials = name
    .split(/\s+/)
    .map((part) => part.charAt(0))
    .join('')
    .slice(0, 2)
    .toUpperCase();
  const frame = {
    width: size,
    height: size,
    borderRadius: size / 2,
    ...(ring ? { borderWidth: 2.5, borderColor: colors.primary } : {}),
  };
  return uri ? (
    <Image source={{ uri }} accessibilityLabel={alt} style={frame} />
  ) : (
    <View
      accessibilityRole="image"
      accessibilityLabel={alt}
      style={{
        ...frame,
        backgroundColor: colors.surfaceMuted,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <RNText
        style={{ ...font('label'), fontSize: Math.max(13, size / 3), color: colors.textMuted }}
      >
        {initials}
      </RNText>
    </View>
  );
}

/** @param {{ children: import('react').ReactNode, padded?: boolean }} props */
export function Card({ children, padded = true }) {
  const { colors, radius: r, space: sp } = useTheme();
  return (
    <View
      style={{
        padding: padded ? sp[4] : 0,
        borderWidth: 1,
        borderColor: colors.borderSubtle,
        borderRadius: r.card,
        backgroundColor: colors.surface,
      }}
    >
      {children}
    </View>
  );
}

/**
 * A bottom sheet (React Native Modal); the system back gesture closes it.
 * @param {{ open: boolean, onClose: () => void, title: string, children: import('react').ReactNode }} props
 */
export function Sheet({ open, onClose, title, children }) {
  const { colors, radius: r, space: sp, shadow } = useTheme();
  return (
    <RNModal
      visible={open}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      aria-label={title}
    >
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: colors.scrim }}>
        <View
          accessibilityViewIsModal
          style={{
            backgroundColor: colors.surfaceRaised,
            borderTopLeftRadius: r.modal,
            borderTopRightRadius: r.modal,
            padding: sp[6],
            paddingTop: sp[3],
            gap: sp[3],
            ...shadow.modal,
          }}
        >
          <View
            style={{
              alignSelf: 'center',
              width: 40,
              height: 4,
              borderRadius: 2,
              backgroundColor: colors.borderSubtle,
            }}
          />
          <View
            style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
          >
            <Text variant="h2" style={{ flex: 1, fontSize: 20, lineHeight: 26 }}>
              {title}
            </Text>
            <IconButton icon={XIcon} label={t('ui.modal.close')} onPress={onClose} />
          </View>
          {children}
        </View>
      </View>
    </RNModal>
  );
}

/** @param {{ message: string, tone?: 'info' | 'success' | 'error', onDismiss?: () => void }} props */
export function Toast({ message, tone = 'info', onDismiss }) {
  const { colors, radius: r, space: sp, shadow } = useTheme();
  const glyph = tone === 'error' ? CircleX : tone === 'success' ? CircleCheck : null;
  return (
    <View
      accessibilityRole={tone === 'error' ? 'alert' : 'text'}
      accessibilityLiveRegion="polite"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: sp[3],
        paddingVertical: sp[2],
        paddingLeft: sp[4],
        paddingRight: sp[2],
        minHeight: 52,
        borderRadius: r.card,
        borderWidth: 1,
        borderColor: colors.borderSubtle,
        backgroundColor: colors.surfaceRaised,
        ...shadow.modal,
      }}
    >
      {glyph ? (
        <Icon icon={glyph} color={tone === 'error' ? colors.dangerText : colors.successText} />
      ) : null}
      <Text weight={500} style={{ flex: 1 }}>
        {message}
      </Text>
      {onDismiss ? (
        <IconButton icon={XIcon} label={t('ui.toast.dismiss')} onPress={onDismiss} />
      ) : null}
    </View>
  );
}

/**
 * An empty state: an icon in a muted circle (or custom `art`), a title, a line and an action.
 * @param {{ title: string, body?: string, action?: import('react').ReactNode, art?: import('react').ReactNode, icon?: import('react').ComponentType<any> }} props
 */
export function EmptyState({ title, body, action, art, icon }) {
  const { colors, space: sp } = useTheme();
  return (
    <View style={{ alignItems: 'center', padding: sp[7], gap: sp[3] }}>
      {art ??
        (icon ? (
          <View
            style={{
              width: 48,
              height: 48,
              borderRadius: 24,
              backgroundColor: colors.surfaceMuted,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon icon={icon} size={24} color={colors.textMuted} />
          </View>
        ) : null)}
      <Text variant="h3" style={{ textAlign: 'center' }}>
        {title}
      </Text>
      {body ? (
        <Text variant="small" muted style={{ textAlign: 'center' }}>
          {body}
        </Text>
      ) : null}
      {action ?? null}
    </View>
  );
}

/** @param {{ width?: import('react-native').DimensionValue, height?: number, round?: boolean }} props */
export function Skeleton({ width = '100%', height = 16, round = false }) {
  const { colors, radius: r } = useTheme();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width,
        height,
        borderRadius: round ? height / 2 : r.sm,
        backgroundColor: colors.surfaceMuted,
      }}
    />
  );
}

/** @param {{ title: string, subtitle?: string, leading?: import('react').ReactNode, trailing?: import('react').ReactNode, onPress?: () => void, accessibilityLabel?: string }} props */
export function ListItem({ title, subtitle, leading, trailing, onPress, accessibilityLabel }) {
  const { colors, space: sp, minTouchTarget, radius: r } = useTheme();
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      // One announcement for the row (Phase 14): the title, then the subtitle.
      accessibilityLabel={accessibilityLabel ?? (subtitle ? `${title}, ${subtitle}` : title)}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: sp[3],
        minHeight: Math.max(minTouchTarget, 52),
        paddingHorizontal: sp[3],
        paddingVertical: sp[2],
        borderRadius: r.md,
        backgroundColor: pressed ? colors.surfaceMuted : 'transparent',
      })}
    >
      {leading ?? null}
      <View style={{ flex: 1 }}>
        <Text variant="label" numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="small" muted numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing ?? null}
    </Pressable>
  );
}

/** A count or short tag. @param {{ children: import('react').ReactNode, tone?: 'neutral' | 'accent' | 'danger', label?: string }} props */
export function Badge({ children, tone = 'neutral', label }) {
  const { colors, radius: r, space: sp, font } = useTheme();
  const [background, foreground] =
    tone === 'accent'
      ? [colors.primary, colors.onPrimary]
      : tone === 'danger'
        ? [colors.danger, colors.onDanger]
        : [colors.surfaceMuted, colors.text];
  return (
    <View
      accessibilityLabel={label}
      style={{
        minWidth: 22,
        height: 22,
        paddingHorizontal: sp[2],
        borderRadius: r.pill,
        backgroundColor: background,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <RNText style={{ ...font('caption', 600), color: foreground }}>{children}</RNText>
    </View>
  );
}

/** @type {Map<string, import('react').ComponentType<any>>} */
const STATUS_ICONS = new Map([
  ['verified', BadgeCheck],
  ['approved', BadgeCheck],
  ['pending', Clock],
  ['rejected', CircleX],
]);

/**
 * A status pill: soft fill, matching text, a 16 px icon and a word (verified and approved green,
 * pending amber, rejected red).
 * @param {{ status: 'verified' | 'approved' | 'pending' | 'rejected', children: string }} props
 */
export function StatusBadge({ status, children }) {
  const { colors, radius: r, space: sp, font } = useTheme();
  const [bg, fg] =
    status === 'pending'
      ? [colors.warningSoft, colors.warningText]
      : status === 'rejected'
        ? [colors.dangerSoft, colors.dangerText]
        : [colors.successSoft, colors.successText];
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        gap: sp[1],
        minHeight: 22,
        paddingVertical: 2,
        paddingHorizontal: sp[2],
        borderRadius: r.pill,
        backgroundColor: bg,
      }}
    >
      <Icon icon={/** @type {any} */ (STATUS_ICONS.get(status))} size={16} color={fg} />
      <RNText style={{ ...font('caption', 600), color: fg }}>{children}</RNText>
    </View>
  );
}

/** A pill chip with a 1 px outline. @param {{ children: string, icon?: import('react').ComponentType<any> }} props */
export function Chip({ children, icon }) {
  const { colors, radius: r, space: sp, font } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        gap: sp[1],
        minHeight: 32,
        paddingHorizontal: sp[3],
        borderRadius: r.chip,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface,
      }}
    >
      {icon ? <Icon icon={icon} size={16} color={colors.textMuted} /> : null}
      <RNText style={{ ...font('small', 500), color: colors.text }}>{children}</RNText>
    </View>
  );
}

/**
 * The "Vouch" logo (SVG paths from the tokens). The letters use the theme's text colour; the
 * loop is solid burgundy (the theme's primary).
 * @param {{ height?: number }} props
 */
export function Wordmark({ height = 32 }) {
  const { colors } = useTheme();
  const [, , w, h] = wordmark.viewBox.split(' ').map(Number);
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={t('app.name')}>
      <Svg viewBox={wordmark.viewBox} height={height} width={(height * (w ?? 1)) / (h ?? 1)}>
        <Path d={wordmark.letters} fill={colors.text} fillRule="evenodd" />
        <Path d={wordmark.loop} fill={colors.primary} fillRule="evenodd" />
      </Svg>
    </View>
  );
}

/**
 * Phase 15B (ADR 0047): the photos of a post, matching ui-web's ImageGrid. One photo is shown
 * large (4:3); two side by side; three to six in a grid of three, with "+n" on the last tile
 * when more are hidden. Each image has an accessibility label; pressing one calls
 * `onOpen(index)`.
 * @param {{ images: { src400: string, src1080: string, alt: string }[], onOpen?: (index: number) => void, max?: number }} props
 */
export function ImageGrid({ images, onOpen, max = 6 }) {
  const { colors, radius } = useTheme();
  const [width, setWidth] = useState(0);
  if (images.length === 0) return null;
  const shown = images.slice(0, Math.min(max, images.length));
  const hidden = images.length - shown.length;
  const columns = shown.length === 1 ? 1 : shown.length === 2 ? 2 : 3;
  const gap = 4;
  const tile = width > 0 ? (width - gap * (columns - 1)) / columns : 0;
  return (
    <View
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap,
        borderRadius: radius.card,
        overflow: 'hidden',
      }}
    >
      {shown.map((image, i) => {
        const more = i === shown.length - 1 && hidden > 0 ? hidden : 0;
        const size = { width: tile, height: columns === 1 ? (tile * 3) / 4 : tile };
        return (
          <Pressable
            key={`${image.src400}-${i}`}
            accessibilityRole={onOpen ? 'imagebutton' : 'image'}
            accessibilityLabel={more > 0 ? `${image.alt} (+${more})` : image.alt}
            disabled={!onOpen}
            onPress={() => onOpen?.(i)}
            style={{ ...size, backgroundColor: colors.surfaceMuted }}
          >
            <Image
              source={{ uri: columns === 1 ? image.src1080 : image.src400 }}
              accessible={false}
              style={size}
              resizeMode="cover"
            />
            {more > 0 ? (
              <View
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: colors.scrim,
                }}
              >
                <RNText style={{ color: colors.onPrimary, fontSize: 24, fontWeight: '600' }}>
                  +{more}
                </RNText>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}
