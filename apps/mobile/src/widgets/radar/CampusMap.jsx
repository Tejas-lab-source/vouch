// @ts-check
import { campusMapLayout } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Text, useTheme } from '@vouch/ui-native';
import { View } from 'react-native';
import { G, Rect, Svg, Text as SvgText } from 'react-native-svg';

/** @param {'busy' | 'very_busy' | null} level */
export const levelLabel = (level) =>
  level === 'very_busy'
    ? t('radar.map.veryBusy')
    : level === 'busy'
      ? t('radar.map.busy')
      : t('radar.map.quiet');

/**
 * Phase 29 (ADR 0135): a schematic map of the staff-named areas of my campus, tinted by how busy
 * each is. Never a person, never my own position. The same levels are listed below as text.
 * @param {{ areas: ReadonlyArray<{ id: string, name: string, cells: readonly string[], activity: 'busy' | 'very_busy' | null }>, width: number }} props
 */
export function CampusMap({ areas, width }) {
  const { colors, space } = useTheme();
  const height = Math.round(width * 0.66);
  const layout = campusMapLayout(areas, { width, height, pad: 12 });
  if (areas.length === 0) return <Text muted>{t('radar.map.none')}</Text>;
  /** @param {'busy' | 'very_busy' | null} level */
  const fill = (level) =>
    level === 'very_busy'
      ? colors.primary
      : level === 'busy'
        ? colors.secondary
        : colors.surfaceMuted;
  return (
    <View style={{ gap: space[2] }}>
      <View accessible accessibilityRole="image" accessibilityLabel={t('radar.map.label')}>
        <Svg width={width} height={height}>
          {layout.shapes.map((shape) => (
            <G key={shape.id}>
              {shape.rects.map((r, i) => (
                <Rect
                  key={i}
                  x={r.x}
                  y={r.y}
                  width={r.w}
                  height={r.h}
                  fill={fill(shape.activity)}
                  stroke={colors.border}
                  strokeWidth={0.5}
                />
              ))}
              <SvgText
                x={shape.label.x}
                y={shape.label.y}
                fontSize={11}
                fill={shape.activity === 'very_busy' ? colors.onPrimary : colors.text}
                textAnchor="middle"
              >
                {shape.name}
              </SvgText>
            </G>
          ))}
        </Svg>
      </View>
      {areas.map((area) => (
        <Text key={area.id}>
          {t('radar.map.area', { name: area.name, level: levelLabel(area.activity) })}
        </Text>
      ))}
      <Text muted>{t('radar.map.updated')}</Text>
    </View>
  );
}
