// @ts-check
import {
  useGossipConsent,
  useGossipEnabled,
  useGossipSettings,
  useUpdateGossipSettings,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Card, Icon, Modal, ShieldCheck } from '@vouch/ui-web';
import { useState } from 'react';

/** Settings → Gossip: hide it from my feed, withdraw consent (only with `gossip.v1`). */
export function GossipSettings() {
  const enabled = useGossipEnabled();
  const settings = useGossipSettings({ enabled });
  const update = useUpdateGossipSettings();
  const { withdraw } = useGossipConsent();
  const [confirm, setConfirm] = useState(false);
  if (!enabled || !settings.data) return null;
  const data = settings.data;
  return (
    <Card as="section" aria-labelledby="s-gossip">
      <h2 id="s-gossip" className="w-subtitle w-subtitle--icon">
        <Icon icon={ShieldCheck} />
        {t('gossip.settings.title')}
      </h2>
      <label className="w-check">
        <input
          type="checkbox"
          checked={data.hideFromFeed}
          disabled={update.isPending}
          onChange={(e) => update.mutate(e.target.checked)}
        />
        <span>{t('gossip.settings.hideFeed')}</span>
      </label>
      {data.consent ? (
        <Button variant="ghost" onClick={() => setConfirm(true)}>
          {t('gossip.settings.withdraw')}
        </Button>
      ) : null}
      {confirm ? (
        <Modal open onClose={() => setConfirm(false)} title={t('gossip.settings.withdraw')}>
          <p>{t('gossip.settings.withdrawBody')}</p>
          <Button
            variant="danger"
            loading={withdraw.isPending}
            onClick={() => withdraw.mutate(undefined, { onSuccess: () => setConfirm(false) })}
          >
            {t('gossip.settings.withdrawConfirm')}
          </Button>
          <Button variant="ghost" onClick={() => setConfirm(false)}>
            {t('gossip.report.cancel')}
          </Button>
        </Modal>
      ) : null}
    </Card>
  );
}
