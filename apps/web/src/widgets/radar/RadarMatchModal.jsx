// @ts-check
import { t } from '@vouch/i18n';
import { Button, Modal } from '@vouch/ui-web';
import { Link } from 'react-router';

/**
 * "It is a match!" after a Radar like that matched (Phase 29): open the chat or keep going.
 * @param {{ match: { matchId: string, name: string } | null, onClose: () => void }} props
 */
export function RadarMatchModal({ match, onClose }) {
  if (!match) return null;
  return (
    <Modal open onClose={onClose} title={t('radar.match.title')}>
      <div className="w-stack">
        <p>{t('radar.match.body', { name: match.name })}</p>
        <Link className="v-button v-button--primary v-button--block" to={`/chats/${match.matchId}`}>
          {t('radar.match.chat')}
        </Link>
        <Button block variant="secondary" onClick={onClose}>
          {t('radar.match.later')}
        </Button>
      </div>
    </Modal>
  );
}
