// @ts-check
import { useReportContent } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Input, Sheet, Toast } from '@vouch/ui-native';
import { useState } from 'react';
import { ScrollView } from 'react-native';
import { Choice } from '../../shared/ui/Choice.jsx';

const CATEGORIES = /** @type {const} */ ([
  ['scam', 'feed.report.cat.scam'],
  ['impersonation', 'feed.report.cat.impersonation'],
  ['intimate_image', 'feed.report.cat.intimateImage'],
  ['fake_profile', 'feed.report.cat.fakeProfile'],
  ['harassment', 'feed.report.cat.harassment'],
  ['inappropriate_content', 'feed.report.cat.inappropriateContent'],
  ['spam', 'feed.report.cat.spam'],
  ['other', 'feed.report.cat.other'],
]);

/**
 * Report a post or a club (Phase 15B). No person is named: posters are anonymous.
 * @param {{ open: boolean, onClose: () => void, targetType: 'post' | 'club', targetId: string }} props
 */
export function ReportContentSheet({ open, onClose, targetType, targetId }) {
  const report = useReportContent();
  const [category, setCategory] = useState(/** @type {string} */ ('scam'));
  const [note, setNote] = useState('');
  const [mine, setMine] = useState(false);
  const photos = category === 'intimate_image' || category === 'impersonation';
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('feed.report.title', {
        target: t(targetType === 'post' ? 'feed.report.post' : 'feed.report.club'),
      })}
    >
      {report.isSuccess ? (
        <>
          <Toast message={t('feed.report.sent')} tone="success" />
          <Button title={t('common.close')} onPress={onClose} />
        </>
      ) : (
        <ScrollView>
          {CATEGORIES.map(([value, key]) => (
            <Choice
              key={value}
              wide
              label={t(key)}
              selected={category === value}
              onPress={() => setCategory(value)}
            />
          ))}
          {photos ? (
            <Choice
              kind="checkbox"
              wide
              label={t('feed.report.mine')}
              selected={mine}
              onPress={() => setMine(!mine)}
            />
          ) : null}
          <Input
            label={t('feed.report.note')}
            value={note}
            onChangeText={setNote}
            maxLength={500}
            multiline
          />
          {report.isError ? <Toast message={t('common.error')} tone="error" /> : null}
          <Button
            title={t('feed.report.send')}
            loading={report.isPending}
            onPress={() =>
              report.mutate(
                /** @type {any} */ ({
                  targetType,
                  targetId,
                  category,
                  ...(note.trim() ? { note: note.trim() } : {}),
                  ...(photos && mine ? { photosAreMine: true } : {}),
                }),
              )
            }
          />
        </ScrollView>
      )}
    </Sheet>
  );
}
