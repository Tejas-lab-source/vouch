// @ts-check
import { EVENT_REPORT_REASONS, useReportEvent, useReportEventPerson } from '@vouch/features-core';
import { t, tx } from '@vouch/i18n';
import { Button, Modal } from '@vouch/ui-web';
import { useState } from 'react';

/**
 * Reports an event (`target: 'event'`) or its host (`target: 'host'`, context "event").
 * @param {{ eventId: string, hostId?: string, target: 'event' | 'host', onClose: () => void }} props
 */
export function ReportDialog({ eventId, hostId, target, onClose }) {
  const reportEvent = useReportEvent();
  const reportPerson = useReportEventPerson();
  const [reason, setReason] = useState('harassment');
  const [note, setNote] = useState('');
  const [done, setDone] = useState(false);
  const pending = reportEvent.isPending || reportPerson.isPending;
  const submit = () => {
    const opts = { onSuccess: () => setDone(true) };
    if (target === 'host' && hostId) {
      reportPerson.mutate({ targetId: hostId, reason, note: note.trim() || undefined }, opts);
    } else {
      reportEvent.mutate({ eventId, category: reason, note: note.trim() || undefined }, opts);
    }
  };
  return (
    <Modal open title={t('events.report.title')} onClose={onClose}>
      {done ? (
        <div className="w-stack">
          <p role="status">{t('events.safety.reportSent')}</p>
          <Button onClick={onClose}>{t('events.back')}</Button>
        </div>
      ) : (
        <div className="w-stack">
          <fieldset className="w-fieldset">
            <legend>{t('events.report.title')}</legend>
            {EVENT_REPORT_REASONS.map((r) => (
              <label key={r.value} className="w-row">
                <input
                  type="radio"
                  name="event-report"
                  checked={reason === r.value}
                  onChange={() => setReason(r.value)}
                />
                {tx(r.labelKey)}
              </label>
            ))}
          </fieldset>
          <label className="w-stack">
            {t('events.report.note')}
            <textarea
              className="v-input"
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          {reportEvent.isError || reportPerson.isError ? (
            <p role="alert">{t('events.error')}</p>
          ) : null}
          <div className="w-row">
            <Button variant="secondary" onClick={onClose}>
              {t('events.report.cancel')}
            </Button>
            <Button loading={pending} onClick={submit}>
              {t('events.report.submit')}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
