// @ts-check
import { campusMapLayout } from '@vouch/features-core';
import { t } from '@vouch/i18n';

/** @param {'busy' | 'very_busy' | null} level */
export const levelLabel = (level) =>
  level === 'very_busy'
    ? t('radar.map.veryBusy')
    : level === 'busy'
      ? t('radar.map.busy')
      : t('radar.map.quiet');

/**
 * Phase 29 (ADR 0135): a schematic SVG map of the staff-named areas of my campus, tinted by how
 * busy each is. Never a person, never my own position. The same levels are listed as text.
 * @param {{ areas: ReadonlyArray<{ id: string, name: string, cells: readonly string[], activity: 'busy' | 'very_busy' | null }> }} props
 */
export function CampusMap({ areas }) {
  if (areas.length === 0) return <p className="w-muted">{t('radar.map.none')}</p>;
  const layout = campusMapLayout(areas, { width: 360, height: 240, pad: 12 });
  /** @param {'busy' | 'very_busy' | null} level */
  const fill = (level) =>
    level === 'very_busy'
      ? 'var(--color-primary)'
      : level === 'busy'
        ? 'var(--color-primary-soft)'
        : 'var(--color-surface-muted)';
  return (
    <div className="w-stack">
      <svg
        role="img"
        aria-label={t('radar.map.label')}
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        style={{ width: '100%', maxWidth: 480, height: 'auto' }}
      >
        {layout.shapes.map((shape) => (
          <g key={shape.id}>
            {shape.rects.map((r, i) => (
              <rect
                key={i}
                x={r.x}
                y={r.y}
                width={r.w}
                height={r.h}
                fill={fill(shape.activity)}
                stroke="var(--color-border)"
                strokeWidth={0.5}
              />
            ))}
            <text
              x={shape.label.x}
              y={shape.label.y}
              fontSize={11}
              textAnchor="middle"
              fill={
                shape.activity === 'very_busy' ? 'var(--color-on-primary)' : 'var(--color-text)'
              }
            >
              {shape.name}
            </text>
          </g>
        ))}
      </svg>
      <ul className="w-bullets">
        {areas.map((area) => (
          <li key={area.id}>
            {t('radar.map.area', { name: area.name, level: levelLabel(area.activity) })}
          </li>
        ))}
      </ul>
      <p className="w-muted">{t('radar.map.updated')}</p>
    </div>
  );
}
