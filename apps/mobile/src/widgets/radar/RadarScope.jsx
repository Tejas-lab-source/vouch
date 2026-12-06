// @ts-check
import { dotPosition, RADAR_BANDS } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Text, useTheme } from '@vouch/ui-native';
import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, View } from 'react-native';

/**
 * Three labelled rings with a dot per person at the server's angle inside their ring. The sweep
 * is skipped when the system asks for reduced motion. No numbers, map or arrows. The list view is
 * the accessible alternative (dots are still buttons with a full label).
 * @param {{ cards: any[], onOpen: (card: any) => void, size: number }} props
 */
export function RadarScope({ cards, onOpen, size }) {
  const { colors } = useTheme();
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let loop = /** @type {Animated.CompositeAnimation | null} */ (null);
    let cancelled = false;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (cancelled || reduced) return;
      loop = Animated.loop(
        Animated.timing(spin, {
          toValue: 1,
          duration: 6000,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
      );
      loop.start();
    });
    return () => {
      cancelled = true;
      loop?.stop();
    };
  }, [spin]);
  const half = size / 2;
  return (
    <View
      accessibilityLabel={t('radar.rings.label')}
      style={{ width: size, height: size, alignSelf: 'center' }}
    >
      {RADAR_BANDS.map(({ band, radius, labelKey }) => (
        <View
          key={band}
          style={{
            position: 'absolute',
            left: half - radius * half,
            top: half - radius * half,
            width: radius * size,
            height: radius * size,
            borderRadius: radius * half,
            borderWidth: 1,
            borderColor: colors.borderSubtle,
            alignItems: 'center',
          }}
        >
          <Text variant="caption" muted style={{ marginTop: 2 }}>
            {t(labelKey)}
          </Text>
        </View>
      ))}
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: half,
          top: 0,
          width: 2,
          height: half,
          backgroundColor: colors.primary,
          opacity: 0.25,
          transformOrigin: 'bottom',
          transform: [
            { rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) },
          ],
        }}
      />
      {cards.map((item) => {
        const { x, y } = dotPosition(item.band, item.angle);
        const band = RADAR_BANDS.find((b) => b.band === item.band);
        return (
          <Pressable
            key={item.card.userId}
            accessibilityRole="button"
            accessibilityLabel={t('radar.dot.label', {
              name: item.card.name,
              age: item.card.age,
              band: band ? t(band.labelKey) : '',
            })}
            onPress={() => onOpen(item)}
            style={{
              position: 'absolute',
              left: half + x * half - 22,
              top: half + y * half - 22,
              width: 44,
              height: 44,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <View
              style={{
                width: 20,
                height: 20,
                borderRadius: 10,
                backgroundColor: colors.primary,
                opacity: item.activity === 'now' ? 1 : 0.55,
                borderWidth: 2,
                borderColor: colors.surface,
              }}
            />
          </Pressable>
        );
      })}
    </View>
  );
}
