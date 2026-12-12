// @ts-check
import {
  clusterLabelKey,
  useConfig,
  useDiscoveryClusters,
  useDiscoverySettings,
  useFlags,
  useSetDiscoverySettings,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Modal } from '@vouch/ui-web';
import { useId, useState } from 'react';

/**
 * Phase 24 (ADRs 0113, 0115): "Discovering in <cluster> ▼" and the "Show me" filter above the
 * deck. Shown only while the matching flag is on. The server decides what can be chosen and
 * what changed automatically; this only shows it. Never shows how many people are anywhere.
 */
export function DiscoverHeader() {
  const flags = useFlags();
  const clustersOn = flags['discovery.clusters.v1'] === true;
  const filterOn = flags['discovery.college_filter.v1'] === true;
  const settings = useDiscoverySettings({ enabled: clustersOn || filterOn });
  const save = useSetDiscoverySettings();
  const [picking, setPicking] = useState(false);
  const [notice, setNotice] = useState(/** @type {string | null} */ (null));
  if (!(clustersOn || filterOn) || !settings.data) return null;
  const s = settings.data;

  /** @param {Parameters<typeof save.mutate>[0]} body */
  const change = (body) =>
    save.mutate(body, {
      onSuccess: (next) => {
        const auto = next.autoChanged ?? [];
        if (auto.includes('collegeFilter')) setNotice('discovery.notice.filterOff');
        else if (auto.includes('discoveryCluster')) setNotice('discovery.notice.backHome');
        else setNotice(null);
      },
    });

  const shownNotice = notice ?? (s.notice === 'cluster_reset' ? 'discovery.cluster.reset' : null);
  return (
    <div className="w-discover-head">
      {clustersOn ? (
        <Button
          variant="ghost"
          className="w-discover-head__cluster"
          aria-haspopup="dialog"
          disabled={!s.clusterSwitchAllowed}
          onClick={() => setPicking(true)}
        >
          {t('discovery.discoveringIn', { cluster: s.discoveryCluster.name })}
          {s.clusterSwitchAllowed ? <span aria-hidden="true"> ▼</span> : null}
        </Button>
      ) : null}
      {clustersOn && s.filterLocked ? (
        <p className="v-field__hint">{t('discovery.cluster.locked')}</p>
      ) : null}
      {filterOn ? (
        <CollegeFilter
          value={s.collegeFilter}
          locked={s.filterLocked}
          available={s.filterAvailable}
          busy={save.isPending}
          onChange={(collegeFilter) => change({ collegeFilter })}
        />
      ) : null}
      {shownNotice ? (
        <p className="w-discover-head__notice" role="status">
          {t(/** @type {any} */ (shownNotice))}
        </p>
      ) : null}
      {save.isError ? (
        <p className="v-field__error" role="alert">
          {
            /** @type {any} */ (save.error)?.code === 'DISCOVERY_CLUSTER_UNAVAILABLE'
              ? t('discovery.cluster.unavailable')
              : t('common.error')
          }
        </p>
      ) : null}
      {clustersOn ? (
        <ClusterPicker
          open={picking}
          currentId={s.discoveryCluster.id}
          onClose={() => setPicking(false)}
          onPick={(clusterId) => {
            setPicking(false);
            change({ clusterId: clusterId === s.homeCluster.id ? null : clusterId });
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * The segmented "Show me: All colleges | My college" control (ADR 0115, D14).
 * @param {{ value: 'my_college' | 'all_colleges', locked: boolean, available: boolean, busy: boolean, onChange: (v: 'my_college' | 'all_colleges') => void }} props
 */
export function CollegeFilter({ value, locked, available, busy, onChange }) {
  const label = useId();
  const hint = useId();
  const mineDisabled = locked || !available || busy;
  const allDisabled = locked || busy;
  const hintKey = locked
    ? 'discovery.filter.lockedHint'
    : available
      ? null
      : 'discovery.filter.awayHint';
  return (
    <div className="w-segmented-wrap">
      <span id={label} className="w-segmented__label">
        {t('discovery.filter.label')}
      </span>
      <div
        className="w-segmented"
        role="radiogroup"
        aria-labelledby={label}
        aria-describedby={hintKey ? hint : undefined}
      >
        {
          /** @type {const} */ (['all_colleges', 'my_college']).map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={value === option}
              className="w-segmented__option"
              disabled={option === 'my_college' ? mineDisabled : allDisabled}
              onClick={() => value !== option && onChange(option)}
            >
              {t(option === 'my_college' ? 'discovery.filter.mine' : 'discovery.filter.all')}
            </button>
          ))
        }
      </div>
      {hintKey ? (
        <p id={hint} className="v-field__hint">
          {t(/** @type {any} */ (hintKey))}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The cluster list: home first, low-activity ones marked "Few people here yet" and not
 * selectable (D4). No counts, ever.
 * @param {{ open: boolean, currentId: string, onClose: () => void, onPick: (id: string) => void }} props
 */
function ClusterPicker({ open, currentId, onClose, onPick }) {
  const clusters = useDiscoveryClusters({ enabled: open });
  const config = useConfig();
  const perDay = /** @type {any} */ (config.data)?.discovery?.clusterSwitchesPerDay;
  return (
    <Modal open={open} onClose={onClose} title={t('discovery.cluster.title')}>
      <ul className="w-cluster-list">
        {(clusters.data ?? []).map((cluster) => {
          const selectable = cluster.selectable !== false;
          return (
            <li key={cluster.id}>
              <button
                type="button"
                className="w-cluster-list__item"
                aria-current={cluster.id === currentId ? 'true' : undefined}
                disabled={!selectable || cluster.id === currentId}
                onClick={() => onPick(cluster.id)}
              >
                <span className="w-cluster-list__name">{cluster.name}</span>
                <span className="v-field__hint">{t(clusterLabelKey(cluster))}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {typeof perDay === 'number' ? (
        <p className="v-field__hint">{t('discovery.cluster.switchesPerDay', { n: perDay })}</p>
      ) : null}
    </Modal>
  );
}
