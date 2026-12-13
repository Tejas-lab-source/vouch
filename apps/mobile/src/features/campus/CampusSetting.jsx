// @ts-check
import {
  useCancelCampusChange,
  useCollegeHubEnabled,
  useMyCampus,
  useRequestCampusChange,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Input, Skeleton, Text } from '@vouch/ui-native';
import { useState } from 'react';
import { View } from 'react-native';
import { CampusChoices } from './CampusChoices.jsx';

/**
 * Phase 26 (stage A): my campus in Settings and "Change campus" (an admin approves). Only for
 * colleges with more than one campus, while `college_hub.v1` is on.
 */
export function CampusSetting() {
  const on = useCollegeHubEnabled();
  const campus = useMyCampus();
  const request = useRequestCampusChange();
  const cancel = useCancelCampusChange();
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState(/** @type {string | null} */ (null));
  const [reason, setReason] = useState('');
  if (!on) return null;
  if (campus.isPending) return <Skeleton height={44} />;
  const data = campus.data;
  if (!data || data.campuses.length < 2) return null;
  const others = data.campuses.filter((c) => c.id !== data.campus?.id);
  return (
    <View style={{ gap: 8 }}>
      <Text>
        {t('campus.current')}: {data.label}
      </Text>
      {data.pendingRequest ? (
        <>
          <Text muted>
            {t('campus.change.pending', { campus: data.pendingRequest.toCampus.name })}
          </Text>
          <Button
            variant="ghost"
            title={t('campus.change.cancel')}
            loading={cancel.isPending}
            onPress={() => cancel.mutate()}
          />
        </>
      ) : data.campus && !open ? (
        <Button
          variant="secondary"
          title={t('campus.change.title')}
          onPress={() => setOpen(true)}
        />
      ) : data.campus ? (
        <>
          <Text variant="caption" muted>
            {t('campus.change.body')}
          </Text>
          <CampusChoices
            campuses={others}
            value={choice}
            onChange={setChoice}
            label={t('campus.change.title')}
          />
          <Input
            label={t('campus.change.reason')}
            value={reason}
            maxLength={500}
            onChangeText={setReason}
          />
          <Button
            title={t('campus.change.send')}
            disabled={!choice}
            loading={request.isPending}
            onPress={() =>
              choice &&
              request.mutate(
                { campusId: choice, reason: reason.trim() },
                { onSuccess: () => setOpen(false) },
              )
            }
          />
        </>
      ) : null}
      {request.isError || cancel.isError ? (
        <Text accessibilityRole="alert">{t('common.error')}</Text>
      ) : null}
    </View>
  );
}
