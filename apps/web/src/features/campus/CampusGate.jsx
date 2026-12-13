// @ts-check
import { useMyCampus } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Modal } from '@vouch/ui-web';
import { useState } from 'react';
import { useLocation } from 'react-router';
import { CampusPicker } from './CampusPicker.jsx';

/**
 * Phase 26 (stage A): asks a student of a multi-campus college (JIIT: Sector 62 / Sector 128)
 * which campus they are at, once. Only while `college_hub.v1` is on and the server says the
 * campus is not set. "Not now" hides it until the next visit. Not on the College Hub, whose
 * tabs ask in place.
 */
export function CampusGate() {
  const campus = useMyCampus();
  const { pathname } = useLocation();
  const [later, setLater] = useState(false);
  const data = campus.data;
  if (!data?.needsCampus || later || pathname.startsWith('/college')) return null;
  return (
    <Modal open onClose={() => setLater(true)} title={t('campus.picker.title')}>
      <p>{t('campus.picker.body', { college: data.college.shortName ?? data.college.name })}</p>
      <CampusPicker context={data}>
        <Button variant="ghost" type="button" onClick={() => setLater(true)}>
          {t('campus.picker.later')}
        </Button>
      </CampusPicker>
    </Modal>
  );
}
