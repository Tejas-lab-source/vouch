// @ts-check
import { useMyCampus } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { GraduationCap, Icon } from '@vouch/ui-web';
import { NavLink } from 'react-router';

/**
 * Phase 26 (stage B): the "Your College → JIIT · Sector 62" chip in the header (graduation-cap
 * icon; Phase 28: a muted pill, no gold). Opens the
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
      <Icon icon={GraduationCap} size={16} />
      <span className="w-college-chip__lead">{t('college.chip.label')}</span>
      <span aria-hidden="true" className="w-college-chip__arrow">
        →
      </span>
      <strong className="w-college-chip__label">{label}</strong>
    </NavLink>
  );
}
