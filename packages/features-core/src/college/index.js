// @ts-check
import {
  cancelCampusChange,
  getMyCampus,
  requestCampusChange,
  setMyCampus,
} from '@vouch/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFlags, useServices } from '../react.jsx';

/**
 * Phase 26 on the client: my college and campus (stage A), behind `college_hub.v1`. The server
 * decides everything (which campuses, whether the picker shows); these hooks only read and send.
 * @typedef {{ id: string, name: string, slug: string }} Campus
 * @typedef {{
 *   cluster: { id: string, name: string | null },
 *   college: { id: string, name: string, shortName: string | null },
 *   campus: Campus | null,
 *   campuses: Campus[],
 *   needsCampus: boolean,
 *   label: string,
 *   pendingRequest: { id: string, toCampus: Campus, status: string, createdAt: string } | null,
 * }} CampusContext
 */

export const COLLEGE_HUB_FLAG = 'college_hub.v1';
export const CLUBS_FLAG = 'clubs.v1';
export const MY_CAMPUS_KEY = /** @type {const} */ (['vouch', 'my-campus']);

/** The College Hub's tabs, in order, each shown only while its feature's flag is on. */
export const HUB_TABS = Object.freeze([
  { id: 'clubs', flag: 'clubs.v1', labelKey: 'college.hub.tabs.clubs' },
  { id: 'events', flag: 'events.v1', labelKey: 'college.hub.tabs.events' },
  { id: 'gossip', flag: 'gossip.v1', labelKey: 'college.hub.tabs.gossip' },
  { id: 'people', flag: 'search.v1', labelKey: 'college.hub.tabs.people' },
]);

/**
 * The Hub tabs to show for these flags (none while `college_hub.v1` is off).
 * @param {Record<string, boolean> | undefined} flags
 * @returns {typeof HUB_TABS[number][]}
 */
export function visibleHubTabs(flags) {
  const on = new Map(Object.entries(flags ?? {}));
  if (on.get('college_hub.v1') !== true) return [];
  return HUB_TABS.filter((tab) => on.get(tab.flag) === true);
}

/** Whether the College Hub is on for me. */
export function useCollegeHubEnabled() {
  return useFlags()['college_hub.v1'] === true;
}

/** My college, my campus and whether the campus picker must be shown. */
export function useMyCampus({ enabled = true } = {}) {
  const { client } = useServices();
  const on = useCollegeHubEnabled();
  return useQuery({
    queryKey: MY_CAMPUS_KEY,
    enabled: enabled && on,
    staleTime: 5 * 60_000,
    queryFn: async () => /** @type {CampusContext} */ (await getMyCampus(client)),
  });
}

/** @param {'set' | 'request' | 'cancel'} kind */
function useCampusMutation(kind) {
  const { client } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    /** @param {{ campusId?: string, reason?: string }} [input] */
    mutationFn: async (input = {}) => {
      const body = { campusId: /** @type {string} */ (input.campusId) };
      if (kind === 'set') return /** @type {CampusContext} */ (await setMyCampus(client, { body }));
      if (kind === 'request') {
        return /** @type {CampusContext} */ (
          await requestCampusChange(client, { body: { ...body, reason: input.reason ?? '' } })
        );
      }
      return /** @type {CampusContext} */ (await cancelCampusChange(client));
    },
    onSuccess: (data) => {
      queryClient.setQueryData(MY_CAMPUS_KEY, data);
      // Campus-filtered lists (events, gossip, clubs) depend on it.
      void queryClient.invalidateQueries({ queryKey: ['vouch', 'college-hub'] });
    },
  });
}

/** Picks my campus (once). */
export const useSetCampus = () => useCampusMutation('set');
/** Asks to move to another campus (an admin approves). */
export const useRequestCampusChange = () => useCampusMutation('request');
/** Withdraws my pending campus change request. */
export const useCancelCampusChange = () => useCampusMutation('cancel');
