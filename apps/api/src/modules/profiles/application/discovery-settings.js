// @ts-check
import { discoverySettingsChanged, profileUpdated } from '@vouch/contracts';
import { ServiceError } from '@vouch/contracts';

/** Phase 24 flags (ADRs 0113, 0115). */
export const CLUSTERS_FLAG = 'discovery.clusters.v1';

const DAY_MS = 24 * 3600 * 1000;

/**
 * @typedef {'my_college' | 'all_colleges'} CollegeSetting
 * @typedef {{ id: string, name: string, city: string, isHome: boolean, lowActivity: boolean }} ClusterEntry
 * @typedef {'discoveryCluster' | 'collegeFilter' | 'collegeVisibility'} SettingField
 */

/**
 * The settings a profile has right now, with the rules applied (ADR 0115): visibility
 * `my_college` locks the filter; `my_college` filtering exists in the home cluster only.
 * @param {import('../ports.js').ProfileRecord} profile
 * @param {boolean} clustersOn
 */
export function effectiveSettings(profile, clustersOn) {
  const visibility =
    profile.collegeVisibility ?? (profile.onlyMyCollege ? 'my_college' : 'all_colleges');
  const stored = profile.collegeFilter ?? (profile.onlyMyCollege ? 'my_college' : 'all_colleges');
  const discoveryClusterId = clustersOn ? (profile.discoveryClusterId ?? null) : null;
  const atHome = !discoveryClusterId || discoveryClusterId === profile.clusterId;
  const locked = visibility === 'my_college';
  /** @type {CollegeSetting} */
  const collegeFilter = locked ? 'my_college' : atHome ? stored : 'all_colleges';
  return {
    visibility: /** @type {CollegeSetting} */ (visibility),
    collegeFilter,
    discoveryClusterId: atHome ? null : discoveryClusterId,
    effectiveClusterId: atHome ? profile.clusterId : /** @type {string} */ (discoveryClusterId),
    locked,
    atHome,
  };
}

/**
 * Discovery settings (Phase 24): the clusters a student may choose, and the discovery cluster,
 * college filter and college visibility. The profiles module owns the columns; discovery reads
 * them through `profiles.candidates_v` and rebuilds decks from `profile.updated.v1`.
 * @param {import('../ports.js').ProfilesDeps} deps
 * @param {{ ensureProfile: (userId: string) => Promise<unknown> }} helpers
 */
export function makeDiscoverySettings(deps, { ensureProfile }) {
  const { useCase, uow, read, clock, metrics } = deps;
  const settings = {
    minActive: deps.discoverySettings?.minActive ?? 30,
    switchPerDay: deps.discoverySettings?.switchPerDay ?? 10,
  };

  /** Fails closed: an unreadable flag means "no cluster switching". @param {string} userId */
  const clustersOn = async (userId) =>
    deps.flags
      ? deps.flags
          .isEnabledOr(CLUSTERS_FLAG, { userId }, deps.discoverySettings?.clustersDefault ?? false)
          .catch(() => false)
      : false;

  /**
   * The cluster list with home and activity marks. Counts never leave this function.
   * @param {import('../ports.js').ProfilesStores} stores
   * @param {import('../ports.js').ProfileRecord} profile
   */
  async function clustersFor(stores, profile) {
    const [all, counts] = await Promise.all([
      stores.clusters.list(),
      stores.clusters.activeCounts(),
    ]);
    /** @type {Map<string, ClusterEntry>} */
    const byId = new Map(
      all.map((c) => [
        c.id,
        {
          id: c.id,
          name: c.name,
          city: c.city,
          isHome: c.id === profile.clusterId,
          lowActivity: (counts.get(c.id) ?? 0) < settings.minActive,
        },
      ]),
    );
    const home = byId.get(profile.clusterId) ?? {
      // A home cluster whose colleges were all deactivated is still home.
      id: profile.clusterId,
      name: 'Home',
      city: 'Home',
      isHome: true,
      lowActivity: true,
    };
    /** Home, the student's current choice (kept even when it gets quiet), and active clusters. */
    const selectable = (/** @type {ClusterEntry} */ c) =>
      c.isHome || c.id === profile.discoveryClusterId || !c.lowActivity;
    return { byId, home, selectable };
  }

  /**
   * @param {import('../ports.js').ProfileRecord} profile
   * @param {Awaited<ReturnType<typeof clustersFor>>} clusters
   * @param {boolean} on
   * @param {'cluster_reset' | null} notice
   * @param {boolean} verified  Phase 30: the server's student status.
   */
  function viewOf(profile, clusters, on, notice, verified) {
    const e = effectiveSettings(profile, on);
    return {
      homeCluster: clusters.home,
      discoveryCluster: e.discoveryClusterId
        ? (clusters.byId.get(e.discoveryClusterId) ?? clusters.home)
        : clusters.home,
      collegeFilter: e.collegeFilter,
      collegeVisibility: e.visibility,
      filterLocked: e.locked,
      filterAvailable: e.atHome,
      clusterSwitchAllowed: on && profile.status === 'active' && !e.locked,
      notice,
      version: profile.discoverySettingsVersion ?? 0,
      verifiedStudentsOnly: profile.verifiedStudentsOnly ?? false,
      faceNoticeDue: verified && !profile.faceNoticeSeenAt,
    };
  }

  /**
   * Phase 30 (ADR 0141): whether the account is a verified student, from identity (never a
   * token). Fails closed: an unknown account is not.
   * @param {string} userId
   */
  async function studentVerified(userId) {
    const [user] = await deps.identity.getUsersByIds([userId]);
    const method = user?.verificationMethod ?? 'college_email';
    return user?.status === 'active' && (method === 'college_email' || method === 'id_card');
  }

  /**
   * Saves new settings (bumping the version) and emits the events, in the caller's transaction.
   * @param {{ stores: import('../ports.js').ProfilesStores, emit: (event: any, payload: unknown) => Promise<number> }} scope
   * @param {import('../ports.js').ProfileRecord} profile
   * @param {{ discoveryClusterId: string | null, collegeFilter: CollegeSetting, collegeVisibility: CollegeSetting }} next
   * @param {SettingField[]} changed
   * @param {Date} at
   */
  async function save(scope, profile, next, changed, at) {
    const version = await scope.stores.profiles.setDiscoverySettings(profile.userId, next, at);
    const fields = /** @type {string[]} */ ([...changed]);
    if (changed.includes('collegeVisibility')) fields.push('onlyMyCollege');
    await scope.emit(profileUpdated, {
      userId: profile.userId,
      status: profile.status,
      changed: fields,
      updatedAt: at.toISOString(),
    });
    await scope.emit(discoverySettingsChanged, {
      userId: profile.userId,
      version,
      changed,
      changedAt: at.toISOString(),
    });
    return {
      ...profile,
      discoveryClusterId: next.discoveryClusterId,
      collegeFilter: next.collegeFilter,
      collegeVisibility: next.collegeVisibility,
      onlyMyCollege: next.collegeVisibility === 'my_college',
      discoverySettingsVersion: version,
    };
  }

  const listDiscoveryClusters = useCase(
    'profiles.listDiscoveryClusters',
    async (/** @type {unknown} */ _input, ctx) => {
      const userId = /** @type {string} */ (ctx.actor?.userId);
      await ensureProfile(userId);
      const on = await clustersOn(userId);
      return read(async (stores) => {
        const profile = await stores.profiles.find(userId);
        if (!profile) throw new ServiceError('NOT_FOUND');
        const clusters = await clustersFor(stores, profile);
        if (!on) return { clusters: [{ ...clusters.home, selectable: true }] };
        // D4: every cluster with an active college is listed; a low-activity one is shown as
        // "Few people here yet" and cannot be chosen (unless it is home or already chosen).
        const list = [...clusters.byId.values()];
        if (!list.some((c) => c.isHome)) list.unshift(clusters.home);
        // Home first, then by name.
        list.sort((a, b) => Number(b.isHome) - Number(a.isHome) || a.name.localeCompare(b.name));
        return { clusters: list.map((c) => ({ ...c, selectable: clusters.selectable(c) })) };
      });
    },
  );

  const getDiscoverySettings = useCase(
    'profiles.getDiscoverySettings',
    async (/** @type {unknown} */ _input, ctx) => {
      const userId = /** @type {string} */ (ctx.actor?.userId);
      await ensureProfile(userId);
      const on = await clustersOn(userId);
      const verified = await studentVerified(userId);
      return uow.run(async (scope) => {
        let profile = await scope.stores.profiles.findForUpdate(userId);
        if (!profile) throw new ServiceError('NOT_FOUND');
        const clusters = await clustersFor(scope.stores, profile);
        /** @type {'cluster_reset' | null} */
        let notice = null;
        // The chosen cluster was deleted or merged away: back home, with a notice.
        if (profile.discoveryClusterId && !clusters.byId.has(profile.discoveryClusterId)) {
          profile = await save(
            scope,
            profile,
            {
              discoveryClusterId: null,
              collegeFilter: profile.collegeFilter ?? 'all_colleges',
              collegeVisibility: profile.collegeVisibility ?? 'all_colleges',
            },
            ['discoveryCluster'],
            clock.now(),
          );
          notice = 'cluster_reset';
        }
        return viewOf(profile, clusters, on, notice, verified);
      });
    },
  );

  const putDiscoverySettings = useCase(
    'profiles.putDiscoverySettings',
    /** @param {{ clusterId?: string | null, collegeFilter?: CollegeSetting, collegeVisibility?: CollegeSetting, verifiedStudentsOnly?: boolean, faceNoticeSeen?: true }} input */
    async (input, ctx) => {
      const userId = /** @type {string} */ (ctx.actor?.userId);
      await ensureProfile(userId);
      const on = await clustersOn(userId);
      const verified = await studentVerified(userId);
      // Phase 30 (A3): a claimed college never counts as the account's own college.
      if (
        !verified &&
        (input.collegeFilter === 'my_college' || input.collegeVisibility === 'my_college')
      ) {
        throw new ServiceError('STUDENT_VERIFICATION_REQUIRED', {
          details: { action: 'upload_student_id' },
        });
      }
      const result = await uow.run(async (scope) => {
        const profile = await scope.stores.profiles.findForUpdate(userId);
        if (!profile) throw new ServiceError('NOT_FOUND');
        const clusters = await clustersFor(scope.stores, profile);
        const current = effectiveSettings(profile, on);
        let cluster = current.discoveryClusterId;
        let visibility = current.visibility;
        // The stored filter, not the effective one: leaving and returning home must not
        // silently turn `my_college` back on (it was set to `all_colleges` on leaving).
        let filter = profile.collegeFilter ?? current.collegeFilter;
        /** @type {('collegeFilter' | 'discoveryCluster')[]} */
        const autoChanged = [];

        if (input.collegeVisibility !== undefined) {
          visibility = input.collegeVisibility;
          if (visibility === 'my_college') {
            // D14: visible to my college only → discover my college only, at home.
            filter = 'my_college';
            if (cluster !== null) {
              cluster = null;
              autoChanged.push('discoveryCluster');
            }
          }
        }
        if (input.clusterId !== undefined) {
          const target = input.clusterId === profile.clusterId ? null : input.clusterId;
          if (target !== cluster) {
            if (target !== null) {
              if (!on) throw new ServiceError('FEATURE_DISABLED');
              if (visibility === 'my_college') throw new ServiceError('DISCOVERY_FILTER_LOCKED');
              if (profile.status !== 'active') throw new ServiceError('PROFILE_INCOMPLETE');
              const entry = clusters.byId.get(target);
              if (!entry || !clusters.selectable(entry)) {
                throw new ServiceError('DISCOVERY_CLUSTER_UNAVAILABLE');
              }
            }
            if (deps.rateLimiter) {
              // A generic RATE_LIMITED; the limit itself is not disclosed.
              await deps.rateLimiter.hit([
                {
                  key: `discovery:cluster-switch:${userId}`,
                  max: settings.switchPerDay,
                  windowMs: DAY_MS,
                },
              ]);
            }
            cluster = target;
          }
        }
        if (input.collegeFilter !== undefined) {
          if (visibility === 'my_college' && input.collegeFilter !== 'my_college') {
            throw new ServiceError('DISCOVERY_FILTER_LOCKED');
          }
          if (input.collegeFilter === 'my_college' && cluster !== null) {
            throw new ServiceError('COLLEGE_FILTER_NOT_AVAILABLE');
          }
          filter = input.collegeFilter;
        }
        if (cluster !== null && filter === 'my_college') {
          filter = 'all_colleges';
          autoChanged.push('collegeFilter');
        }

        /** @type {SettingField[]} */
        const changed = [];
        if (cluster !== (profile.discoveryClusterId ?? null)) changed.push('discoveryCluster');
        if (filter !== (profile.collegeFilter ?? 'all_colleges')) changed.push('collegeFilter');
        if (visibility !== (profile.collegeVisibility ?? 'all_colleges')) {
          changed.push('collegeVisibility');
        }
        let next =
          changed.length === 0
            ? profile
            : await save(
                scope,
                profile,
                {
                  discoveryClusterId: cluster,
                  collegeFilter: filter,
                  collegeVisibility: visibility,
                },
                changed,
                clock.now(),
              );
        // Phase 30 (ADR 0139, A4): "Only show verified students" and the one-time notice.
        if (input.verifiedStudentsOnly !== undefined || input.faceNoticeSeen) {
          const at = clock.now();
          const version = await scope.stores.profiles.setStudentSettings(
            userId,
            {
              ...(input.verifiedStudentsOnly === undefined
                ? {}
                : { verifiedStudentsOnly: input.verifiedStudentsOnly }),
              ...(input.faceNoticeSeen ? { noticeSeenAt: at } : {}),
            },
            at,
          );
          if (version !== (next.discoverySettingsVersion ?? 0)) {
            await scope.emit(discoverySettingsChanged, {
              userId,
              version,
              changed: ['verifiedStudents'],
              changedAt: at.toISOString(),
            });
          }
          next = {
            ...next,
            discoverySettingsVersion: version,
            verifiedStudentsOnly: input.verifiedStudentsOnly ?? next.verifiedStudentsOnly ?? false,
            faceNoticeSeenAt: next.faceNoticeSeenAt ?? (input.faceNoticeSeen ? at : null),
          };
        }
        return { view: viewOf(next, clusters, on, null, verified), autoChanged, changed };
      });
      if (result.changed.includes('discoveryCluster')) {
        metrics?.count('vouch_discovery_cluster_switches_total', 'Discovery cluster changes.', {
          to: result.view.discoveryCluster.isHome ? 'home' : 'other',
        });
      }
      if (result.changed.includes('collegeFilter')) {
        metrics?.count('vouch_discovery_college_filter_changes_total', 'College filter changes.', {
          value: result.view.collegeFilter,
          auto: String(result.autoChanged.includes('collegeFilter')),
        });
      }
      if (result.autoChanged.length > 0) {
        metrics?.count(
          'vouch_discovery_auto_changed_total',
          'Settings changed automatically by a cluster or visibility change.',
          { field: result.autoChanged.join('+') },
        );
      }
      return { ...result.view, autoChanged: result.autoChanged };
    },
  );

  /**
   * Phase 24 (D15, ADR 0113): a college moved to another campus cluster (an operator ran
   * `scripts/college-move.js`). Its students' home cluster follows, their settings version is
   * bumped (so decks built for the old cluster are discarded) and discovery rebuilds. Runs every
   * few minutes; idempotent, and a batch at a time.
   * @returns {Promise<{ colleges: number, students: number }>}
   */
  async function syncCollegeClusters() {
    const moves = await read((stores) => stores.clusters.collegeMoves());
    let students = 0;
    for (const move of moves) {
      students += await uow.run(async (scope) => {
        const at = clock.now();
        const moved = await scope.stores.profiles.syncCollegeCluster(
          move.collegeId,
          move.clusterId,
          at,
        );
        for (const person of moved) {
          await scope.emit(profileUpdated, {
            userId: person.userId,
            status: person.status,
            changed: ['discoveryCluster'],
            updatedAt: at.toISOString(),
          });
          await scope.emit(discoverySettingsChanged, {
            userId: person.userId,
            version: person.version,
            changed: ['discoveryCluster'],
            changedAt: at.toISOString(),
          });
        }
        return moved.length;
      });
    }
    if (students > 0) {
      metrics?.count(
        'vouch_discovery_college_cluster_syncs_total',
        'Students whose home cluster followed their college to a new cluster (D15).',
        {},
        students,
      );
    }
    return { colleges: moves.length, students };
  }

  /**
   * Phase 24 (ADR 0117): the onboarding funnel as gauges (pending, active, hidden, activated,
   * saw the success screen). Run with the cluster sync job; totals only, no per-person data.
   */
  async function recordFunnel() {
    if (!metrics?.setGauge) return null;
    const counts = await read((stores) => stores.profiles.funnelCounts());
    for (const [stage, value] of Object.entries(counts)) {
      metrics.setGauge(
        'vouch_profile_funnel',
        'Profiles at each onboarding stage (Phase 24).',
        { stage },
        value,
      );
    }
    return counts;
  }

  return {
    syncCollegeClusters,
    recordFunnel,
    listDiscoveryClusters,
    getDiscoverySettings,
    putDiscoverySettings,
    clustersOn,
    /** Shared with the legacy `onlyMyCollege` path of `updateMyProfile`. */
    saveDiscoverySettings: save,
  };
}
