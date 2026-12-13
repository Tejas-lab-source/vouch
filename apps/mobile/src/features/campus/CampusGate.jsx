// @ts-check
import { useMyCampus, useSetCampus } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Sheet, Text, Toast } from '@vouch/ui-native';
import { useState } from 'react';
import { CampusChoices } from './CampusChoices.jsx';

/**
 * Phase 26 (stage A): asks a student of a multi-campus college which campus they are at, once,
 * while `college_hub.v1` is on. "Not now" hides it until the app opens again.
 */
export function CampusGate() {
  const campus = useMyCampus();
  const save = useSetCampus();
  const [later, setLater] = useState(false);
  const [choice, setChoice] = useState(/** @type {string | null} */ (null));
  const data = campus.data;
  if (!data?.needsCampus || later) return null;
  return (
    <Sheet open onClose={() => setLater(true)} title={t('campus.picker.title')}>
      <Text>
        {t('campus.picker.body', { college: data.college.shortName ?? data.college.name })}
      </Text>
      <CampusChoices
        campuses={data.campuses}
        value={choice}
        onChange={setChoice}
        label={t('campus.picker.title')}
      />
      {save.isError ? <Toast message={t('common.error')} tone="error" /> : null}
      <Button
        title={t('campus.picker.save')}
        disabled={!choice}
        loading={save.isPending}
        onPress={() => choice && save.mutate({ campusId: choice })}
      />
      <Button variant="ghost" title={t('campus.picker.later')} onPress={() => setLater(true)} />
    </Sheet>
  );
}
