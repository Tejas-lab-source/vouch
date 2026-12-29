// @ts-check
import {
  getDiscoverySettings,
  keys,
  listDiscoveryClusters,
  markActivationSeen,
  putDiscoverySettings,
} from '@vouch/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServices } from '../react.jsx';

/**
 * Phase 24 on the client (ADRs 0113, 0115, 0117, 0118). The server decides everything: which
 * clusters can be chosen, whether the college filter is available or locked, and what changed
 * automatically. These hooks only read and send.
 * @typedef {'my_college' | 'all_colleges'} CollegeSetting
 * @typedef {{ id: string, name: string, city: string, isHome: boolean, lowActivity: boolean, selectable?: boolean }} ClusterEntry
 * @typedef {{
 *   homeCluster: ClusterEntry,
 *   discoveryCluster: ClusterEntry,
 *   collegeFilter: CollegeSetting,
 *   collegeVisibility: CollegeSetting,
 *   filterLocked: boolean,
 *   filterAvailable: boolean,
 *   clusterSwitchAllowed: boolean,
 *   notice: 'cluster_reset' | null,
 *   version: number,
 *   autoChanged?: Array<'collegeFilter' | 'discoveryCluster'>,
 *   verifiedStudentsOnly?: boolean,
 *   faceNoticeDue?: boolean,
 * }} DiscoverySettings
 */

export const DISCOVERY_SETTINGS_KEY = /** @type {const} */ (['vouch', 'discovery-settings']);
const CLUSTERS_KEY = /** @type {const} */ (['vouch', 'discovery-clusters']);

/** Where and whom the student discovers. */
export function useDiscoverySettings({ enabled = true } = {}) {
  const { client } = useServices();
  return useQuery({
    queryKey: DISCOVERY_SETTINGS_KEY,
    enabled,
    queryFn: async () => /** @type {DiscoverySettings} */ (await getDiscoverySettings(client)),
  });
}

/** The clusters the student may choose from (home first; never a count). */
export function useDiscoveryClusters({ enabled = true } = {}) {
  const { client } = useServices();
  return useQuery({
    queryKey: CLUSTERS_KEY,
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async () =>
      /** @type {{ clusters: ClusterEntry[] }} */ (await listDiscoveryClusters(client)).clusters,
  });
}

/**
 * Changes the cluster (`clusterId`, null = home), the college filter or the visibility. The
 * answer (with `autoChanged`) replaces the cached settings; the deck and profile are refetched,
 * because the server dropped the old deck.
 */
export function useSetDiscoverySettings() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {{ clusterId?: string | null, collegeFilter?: CollegeSetting, collegeVisibility?: CollegeSetting, verifiedStudentsOnly?: boolean, faceNoticeSeen?: true }} body */
    mutationFn: async (body) =>
      /** @type {DiscoverySettings} */ (await putDiscoverySettings(client, { body })),
    onSuccess: (settings) => {
      queryClient.setQueryData(DISCOVERY_SETTINGS_KEY, settings);
      void queryClient.invalidateQueries({ queryKey: keys.deck() });
      void queryClient.invalidateQueries({ queryKey: keys.me() });
    },
  });
}

/** The one-time "your profile is live" screen was shown (any device). */
export function useMarkActivationSeen() {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => markActivationSeen(client),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: keys.me() }),
  });
}

/**
 * The text key for a cluster's label in the selector (D4: never a count).
 * @param {ClusterEntry} cluster
 */
export function clusterLabelKey(cluster) {
  if (cluster.isHome) return 'discovery.cluster.home';
  return cluster.lowActivity ? 'discovery.cluster.fewPeople' : 'discovery.cluster.other';
}

/**
 * A server code (snake_case) as a text-key segment (letters only, camelCase).
 * @param {string} code
 */
export function stateCodeKey(code) {
  return code.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
}

/**
 * The completion hub's rows in display order, with the text key of each (ADR 0117).
 * @param {import('../profile/index.js').ProfileState | undefined} state
 */
export function completionRows(state) {
  return (state?.completion.items ?? []).map((item) => ({
    ...item,
    labelKey: `profileState.item.${stateCodeKey(item.key)}`,
    stateKey: `profileState.itemState.${stateCodeKey(item.state)}`,
  }));
}
