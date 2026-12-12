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
import { Button, Sheet, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

/**
 * Phase 24 (ADRs 0113, 0115): "Discovering in <cluster> ▼" and the "Show me" filter above the
 * deck, each behind its flag. The server decides what can be chosen; never shows counts.
 */
export function DiscoverHeader() {
  const flags = useFlags();
  const clustersOn = flags['discovery.clusters.v1'] === true;
  const filterOn = flags['discovery.college_filter.v1'] === true;
  const settings = useDiscoverySettings({ enabled: clustersOn || filterOn });
  const save = useSetDiscoverySettings();
  const [picking, setPicking] = useState(false);
  const [notice, setNotice] = useState(/** @type {string | null} */ (null));
  const { colors, space, radius } = useTheme();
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
    <View style={{ gap: space[2], paddingHorizontal: space[4], paddingTop: space[2] }}>
      {clustersOn ? (
        <Button
          variant="ghost"
          compact
          disabled={!s.clusterSwitchAllowed}
          title={`${t('discovery.discoveringIn', { cluster: s.discoveryCluster.name })}${
            s.clusterSwitchAllowed ? ' ▼' : ''
          }`}
          accessibilityLabel={t('discovery.changeCluster')}
          onPress={() => setPicking(true)}
        />
      ) : null}
      {clustersOn && s.filterLocked ? (
        <Text variant="caption" muted>
          {t('discovery.cluster.locked')}
        </Text>
      ) : null}
      {filterOn ? (
        <View style={{ gap: space[1] }}>
          <Text variant="label">{t('discovery.filter.label')}</Text>
          <View
            accessibilityRole="radiogroup"
            style={{
              flexDirection: 'row',
              alignSelf: 'flex-start',
              borderRadius: radius.pill,
              borderWidth: 1,
              borderColor: colors.border,
              padding: 2,
            }}
          >
            {
              /** @type {const} */ (['all_colleges', 'my_college']).map((option) => {
                const selected = s.collegeFilter === option;
                const disabled =
                  s.filterLocked ||
                  save.isPending ||
                  (option === 'my_college' && !s.filterAvailable);
                return (
                  <Pressable
                    key={option}
                    accessibilityRole="radio"
                    accessibilityLabel={t(
                      option === 'my_college' ? 'discovery.filter.mine' : 'discovery.filter.all',
                    )}
                    accessibilityState={{ checked: selected, disabled }}
                    disabled={disabled}
                    onPress={() => !selected && change({ collegeFilter: option })}
                    style={{
                      minHeight: 44,
                      justifyContent: 'center',
                      paddingHorizontal: space[4],
                      borderRadius: radius.pill,
                      backgroundColor: selected ? colors.primary : 'transparent',
                      opacity: disabled && !selected ? 0.55 : 1,
                    }}
                  >
                    <Text color={selected ? colors.onPrimary : undefined}>
                      {t(
                        option === 'my_college' ? 'discovery.filter.mine' : 'discovery.filter.all',
                      )}
                    </Text>
                  </Pressable>
                );
              })
            }
          </View>
          {s.filterLocked || !s.filterAvailable ? (
            <Text variant="caption" muted>
              {t(s.filterLocked ? 'discovery.filter.lockedHint' : 'discovery.filter.awayHint')}
            </Text>
          ) : null}
        </View>
      ) : null}
      {shownNotice ? (
        <Text accessibilityLiveRegion="polite" color={colors.warningText}>
          {t(/** @type {any} */ (shownNotice))}
        </Text>
      ) : null}
      {save.isError ? (
        <Text accessibilityRole="alert" color={colors.dangerText}>
          {
            /** @type {any} */ (save.error)?.code === 'DISCOVERY_CLUSTER_UNAVAILABLE'
              ? t('discovery.cluster.unavailable')
              : t('common.error')
          }
        </Text>
      ) : null}
      {clustersOn ? (
        <ClusterSheet
          open={picking}
          currentId={s.discoveryCluster.id}
          onClose={() => setPicking(false)}
          onPick={(id) => {
            setPicking(false);
            change({ clusterId: id === s.homeCluster.id ? null : id });
          }}
        />
      ) : null}
    </View>
  );
}

/**
 * Home first; low-activity clusters say "Few people here yet" and cannot be chosen (D4).
 * @param {{ open: boolean, currentId: string, onClose: () => void, onPick: (id: string) => void }} props
 */
function ClusterSheet({ open, currentId, onClose, onPick }) {
  const clusters = useDiscoveryClusters({ enabled: open });
  const config = useConfig();
  const perDay = /** @type {any} */ (config.data)?.discovery?.clusterSwitchesPerDay;
  const { colors, space, radius } = useTheme();
  return (
    <Sheet open={open} onClose={onClose} title={t('discovery.cluster.title')}>
      <View style={{ gap: space[2] }}>
        {(clusters.data ?? []).map((cluster) => {
          const current = cluster.id === currentId;
          const disabled = current || cluster.selectable === false;
          return (
            <Pressable
              key={cluster.id}
              accessibilityRole="button"
              accessibilityLabel={`${cluster.name}, ${t(clusterLabelKey(cluster))}`}
              accessibilityState={{ selected: current, disabled }}
              disabled={disabled}
              onPress={() => onPick(cluster.id)}
              style={{
                minHeight: 44,
                padding: space[3],
                borderRadius: radius.input,
                borderWidth: 1,
                borderColor: current ? colors.primary : colors.border,
                opacity: disabled && !current ? 0.6 : 1,
              }}
            >
              <Text variant="label">{cluster.name}</Text>
              <Text variant="caption" muted>
                {t(clusterLabelKey(cluster))}
              </Text>
            </Pressable>
          );
        })}
        {typeof perDay === 'number' ? (
          <Text variant="caption" muted>
            {t('discovery.cluster.switchesPerDay', { n: perDay })}
          </Text>
        ) : null}
      </View>
    </Sheet>
  );
}
