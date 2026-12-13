// @ts-check
import { useMyCampus } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { NavLink } from 'react-router';

/**
 * Phase 26 (stage B): the "🎓 Your College → JIIT · Sector 62" chip in the header. Opens the
 * College Hub. Shown only while `college_hub.v1` is on.
 */
export function CollegeChip() {
  const campus = useMyCampus();
  const label = campus.data?.label;
  if (!label) return null;
  return (
    <NavLink
      to="/college"
      className={({ isActive }) => `w-college-chip${isActive ? ' w-college-chip--active' : ''}`}
      aria-label={`${t('college.chip.label')}: ${label}`}
    >
      <span aria-hidden="true">🎓</span>
      <span className="w-college-chip__lead">{t('college.chip.label')}</span>
      <span aria-hidden="true" className="w-college-chip__arrow">
        →
      </span>
      <strong className="w-college-chip__label">{label}</strong>
    </NavLink>
  );
}
