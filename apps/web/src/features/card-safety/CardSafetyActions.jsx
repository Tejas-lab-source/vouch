// @ts-check
import { REPORT_CATEGORIES, reportCategory } from '@vouch/domain';
import { useBlock, useReport } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Ban, Button, Flag, Icon, icons, Modal } from '@vouch/ui-web';
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { DownloadChat } from '../../entities/conversation-export/DownloadChat.jsx';

/**
 * Report and Block for someone's card. Blocking asks for confirmation and removes them from
 * the deck and matches at once; it is never revealed to them.
 *
 * Phase 15A (ADR 0033): the precise categories (intimate images first), which photos (by
 * position on their card), "these are my photos" for a fake profile (handled as
 * impersonation), and in a chat the last messages from them. Intimate images and
 * impersonation are hidden at once; the worst categories then offer the victim help screen.
 * In a chat, "Download this chat" (evidence) is in the menu before any report, and in the
 * report dialog (decision 30).
 * @param {{ user: { userId: string, name: string }, context?: 'profile' | 'chat' | 'radar', conversationId?: string, photoCount?: number, recentSeqs?: number[], onBlocked?: () => void, openRequest?: { seq: number } | null, menu?: boolean }} props
 *   `menu` (Phase 28, C3): the actions sit behind one ⋮ button (the chat header).
 *   `openRequest` (Phase 22): opens the report dialog from outside, e.g. from a game card.
 */
export function CardSafetyActions({
  user,
  context = 'profile',
  conversationId,
  photoCount = 0,
  recentSeqs = [],
  onBlocked,
  openRequest = null,
  menu = false,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const menuId = useId();
  useEffect(() => {
    if (!menuOpen) return undefined;
    /** @param {MouseEvent} event */
    const outside = (event) => {
      if (!menuRef.current?.contains(/** @type {Node} */ (event.target))) setMenuOpen(false);
    };
    /** @param {KeyboardEvent} event */
    const escape = (event) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [menuOpen]);
  const [dialog, setDialog] = useState(/** @type {null | 'report' | 'block'} */ (null));
  const [reason, setReason] = useState(/** @type {string | null} */ (null));
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState(/** @type {number[]} */ ([]));
  const [photosAreMine, setPhotosAreMine] = useState(false);
  const [withMessages, setWithMessages] = useState(true);
  useEffect(() => {
    if (openRequest) setDialog('report');
  }, [openRequest]);
  const report = useReport();
  const block = useBlock();
  const legend = useId();
  const photosLegend = useId();
  const noteId = useId();
  const category = reason ? reportCategory(reason) : null;
  const close = () => {
    setDialog(null);
    setReason(null);
    setNote('');
    setPhotos([]);
    setPhotosAreMine(false);
    setWithMessages(true);
    report.reset();
  };
  /** @param {number} i */
  const togglePhoto = (i) =>
    setPhotos((current) =>
      current.includes(i) ? current.filter((p) => p !== i) : [...current, i],
    );
  const helpHref = conversationId ? `/safety/help?c=${conversationId}` : '/safety/help';
  return (
    <div className={menu ? 'w-more' : 'w-row'} ref={menu ? menuRef : undefined}>
      {menu ? (
        <button
          type="button"
          className="v-round v-round--ghost"
          aria-label={t('safety.more')}
          aria-expanded={menuOpen}
          aria-controls={menuId}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <Icon icon={icons.more} />
        </button>
      ) : null}
      {!menu || menuOpen ? (
        <div className={menu ? 'w-more__panel' : 'w-row'} id={menu ? menuId : undefined}>
          <Button
            variant="ghost"
            icon={Flag}
            onClick={() => {
              setMenuOpen(false);
              setDialog('report');
            }}
          >
            {t('safety.report')}
          </Button>
          <Button
            variant="ghost"
            icon={Ban}
            onClick={() => {
              setMenuOpen(false);
              setDialog('block');
            }}
          >
            {t('safety.block')}
          </Button>
          {conversationId ? <DownloadChat conversationId={conversationId} variant="ghost" /> : null}
        </div>
      ) : null}
      <Modal
        open={dialog === 'report'}
        onClose={close}
        title={t('safety.report.title', { name: user.name })}
      >
        {report.isSuccess ? (
          <div>
            <p role="status">{t('safety.report.sent')}</p>
            {conversationId ? <DownloadChat conversationId={conversationId} /> : null}
            {category?.help ? (
              <Link className="v-button v-button--primary v-button--block" to={helpHref}>
                {t('safety.report.getHelp')}
              </Link>
            ) : null}
          </div>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!reason) return;
              const seqs = category?.messages && withMessages ? recentSeqs.slice(-20) : [];
              report.mutate({
                targetId: user.userId,
                context,
                reason: /** @type {any} */ (reason),
                ...(conversationId ? { conversationId } : {}),
                ...(note.trim() ? { note: note.trim() } : {}),
                ...(category?.photos && photos.length > 0 ? { photoIndexes: photos } : {}),
                ...(context === 'chat' && seqs.length > 0 ? { messageSeqs: seqs } : {}),
                ...(reason === 'fake_profile' && photosAreMine ? { photosAreMine: true } : {}),
              });
            }}
          >
            <fieldset className="w-fieldset" aria-labelledby={legend}>
              <legend id={legend} className="v-field__label">
                {t('safety.report.reason')}
              </legend>
              {REPORT_CATEGORIES.map(({ code, key }) => (
                <label key={code} className="w-check">
                  <input
                    type="radio"
                    name="reason"
                    value={code}
                    checked={reason === code}
                    onChange={() => setReason(code)}
                  />
                  {t(/** @type {any} */ (key))}
                </label>
              ))}
            </fieldset>
            {reason === 'intimate_image' || (reason === 'fake_profile' && photosAreMine) ? (
              <p className="w-muted" role="note">
                {t('safety.report.urgent')}
              </p>
            ) : null}
            {reason === 'fake_profile' ? (
              <label className="w-check">
                <input
                  type="checkbox"
                  checked={photosAreMine}
                  onChange={(event) => setPhotosAreMine(event.target.checked)}
                />
                {t('safety.report.photosAreMine')}
              </label>
            ) : null}
            {category?.photos && photoCount > 0 ? (
              <fieldset className="w-fieldset" aria-labelledby={photosLegend}>
                <legend id={photosLegend} className="v-field__label">
                  {t('safety.report.photos')}
                </legend>
                {Array.from({ length: Math.min(photoCount, 6) }, (_, i) => (
                  <label key={i} className="w-check">
                    <input
                      type="checkbox"
                      checked={photos.includes(i)}
                      onChange={() => togglePhoto(i)}
                    />
                    {t('safety.report.photoN', { n: i + 1 })}
                  </label>
                ))}
              </fieldset>
            ) : null}
            {context === 'chat' && category?.messages && recentSeqs.length > 0 ? (
              <label className="w-check">
                <input
                  type="checkbox"
                  checked={withMessages}
                  onChange={(event) => setWithMessages(event.target.checked)}
                />
                {t('safety.report.messages', { count: Math.min(recentSeqs.length, 20) })}
              </label>
            ) : null}
            <div className="v-field">
              <label className="v-field__label" htmlFor={noteId}>
                {t('safety.report.note')}
              </label>
              <textarea
                id={noteId}
                className="v-input w-textarea"
                maxLength={500}
                rows={3}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            </div>
            {report.isError ? (
              <p className="v-field__error" role="alert">
                {t('common.error')}
              </p>
            ) : null}
            <Button type="submit" block disabled={!reason} loading={report.isPending}>
              {t('safety.report.submit')}
            </Button>
            {conversationId ? (
              <DownloadChat conversationId={conversationId} variant="ghost" />
            ) : null}
            {category?.help ? (
              <Link className="w-link" to={helpHref}>
                {t('safety.report.getHelp')}
              </Link>
            ) : null}
          </form>
        )}
      </Modal>
      <Modal
        open={dialog === 'block'}
        onClose={close}
        title={t('safety.block.title', { name: user.name })}
      >
        <p>{t('safety.block.body')}</p>
        {block.isError ? (
          <p className="v-field__error" role="alert">
            {t('common.error')}
          </p>
        ) : null}
        <div className="w-row">
          <Button
            variant="danger"
            loading={block.isPending}
            onClick={() =>
              block.mutate(user.userId, {
                onSuccess: () => {
                  close();
                  onBlocked?.();
                },
              })
            }
          >
            {t('safety.block.confirm')}
          </Button>
          <Button variant="secondary" onClick={close}>
            {t('common.cancel')}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
