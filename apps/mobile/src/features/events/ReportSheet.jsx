// @ts-check
import { EVENT_REPORT_REASONS, useReportEvent, useReportEventPerson } from '@vouch/features-core';
import { t, tx } from '@vouch/i18n';
import { Button, Input, Sheet, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { View } from 'react-native';
import { Choice } from '../../shared/ui/Choice.jsx';

/**
 * Reports an event (`target: 'event'`) or its host (`target: 'host'`, context "event").
 * @param {{ eventId: string, hostId?: string, target: 'event' | 'host', onClose: () => void }} props
 */
export function ReportSheet({ eventId, hostId, target, onClose }) {
  const { space } = useTheme();
  const reportEvent = useReportEvent();
  const reportPerson = useReportEventPerson();
  const [reason, setReason] = useState('harassment');
  const [note, setNote] = useState('');
  const [done, setDone] = useState(false);
  const submit = () => {
    const opts = { onSuccess: () => setDone(true) };
    if (target === 'host' && hostId) {
      reportPerson.mutate({ targetId: hostId, reason, note: note.trim() || undefined }, opts);
    } else {
      reportEvent.mutate({ eventId, category: reason, note: note.trim() || undefined }, opts);
    }
  };
  return (
    <Sheet open title={t('events.report.title')} onClose={onClose}>
      <View style={{ gap: space[2] }}>
        {done ? (
          <>
            <Text accessibilityRole="alert">{t('events.safety.reportSent')}</Text>
            <Button title={t('events.back')} onPress={onClose} />
          </>
        ) : (
          <>
            {EVENT_REPORT_REASONS.map((r) => (
              <Choice
                key={r.value}
                label={tx(r.labelKey)}
                selected={reason === r.value}
                onPress={() => setReason(r.value)}
                wide
              />
            ))}
            <Input
              label={t('events.report.note')}
              value={note}
              onChangeText={setNote}
              maxLength={500}
              multiline
            />
            {reportEvent.isError || reportPerson.isError ? <Text>{t('events.error')}</Text> : null}
            <Button
              title={t('events.report.submit')}
              loading={reportEvent.isPending || reportPerson.isPending}
              onPress={submit}
            />
            <Button variant="secondary" title={t('events.report.cancel')} onPress={onClose} />
          </>
        )}
      </View>
    </Sheet>
  );
}
