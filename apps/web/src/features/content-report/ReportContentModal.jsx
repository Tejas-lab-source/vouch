// @ts-check
import { useReportContent } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Modal, Toast } from '@vouch/ui-web';
import { useState } from 'react';

/** The categories offered for posts and clubs, with their strings. */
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
 * Report a post or a club (Phase 15B, ADR 0041). No person is named: posters are anonymous.
 * Intimate images and impersonation disable the content at once, pending review.
 * @param {{ open: boolean, onClose: () => void, targetType: 'post' | 'club', targetId: string }} props
 */
export function ReportContentModal({ open, onClose, targetType, targetId }) {
  const report = useReportContent();
  const [category, setCategory] = useState(/** @type {string} */ ('scam'));
  const [note, setNote] = useState('');
  const [mine, setMine] = useState(false);
  const photos = category === 'intimate_image' || category === 'impersonation';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('feed.report.title', {
        target: t(targetType === 'post' ? 'feed.report.post' : 'feed.report.club'),
      })}
    >
      {report.isSuccess ? (
        <div className="w-stack">
          <Toast message={t('feed.report.sent')} tone="success" />
          <Button onClick={onClose}>{t('common.close')}</Button>
        </div>
      ) : (
        <form
          className="w-stack"
          onSubmit={(event) => {
            event.preventDefault();
            report.mutate(
              /** @type {any} */ ({
                targetType,
                targetId,
                category,
                ...(note.trim() ? { note: note.trim() } : {}),
                ...(photos && mine ? { photosAreMine: true } : {}),
              }),
            );
          }}
        >
          <fieldset className="w-fieldset">
            <legend>{t('feed.report.category')}</legend>
            {CATEGORIES.map(([value, key]) => (
              <label key={value} className="w-check">
                <input
                  type="radio"
                  name="category"
                  value={value}
                  checked={category === value}
                  onChange={() => setCategory(value)}
                />
                {t(key)}
              </label>
            ))}
          </fieldset>
          {photos ? (
            <label className="w-check">
              <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />
              {t('feed.report.mine')}
            </label>
          ) : null}
          <label className="v-field">
            <span className="v-field__label">{t('feed.report.note')}</span>
            <textarea
              className="w-textarea"
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          {report.isError ? <Toast message={t('common.error')} tone="error" /> : null}
          <Button type="submit" loading={report.isPending}>
            {t('feed.report.send')}
          </Button>
        </form>
      )}
    </Modal>
  );
}
