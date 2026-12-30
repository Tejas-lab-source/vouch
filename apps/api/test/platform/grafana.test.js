// @ts-check
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { ALERTS, alertRuleGroup, allDashboards } from '../../../../infra/grafana/build.js';
import {
  contactPointProblem,
  createGrafanaSync,
  isPlaceholderContactPoint,
} from '../../../../infra/grafana/sync.js';
import { createMetrics, createOpsGauges } from '../../src/platform/metrics.js';

const GRAFANA = new URL('../../../../infra/grafana/', import.meta.url);
/** Gauges set by modules (not the ops collector), and where. */
const MODULE_GAUGES = new Map([
  ['vouch_consistency_violations', '../../src/platform/jobs/consistency.js'],
  ['vouch_photo_reviews_overdue', '../../src/modules/media/application/review.js'],
  ['vouch_ncii_cases_overdue', '../../src/modules/safety/application/cases.js'],
  ['vouch_ncii_disable_pending', '../../src/modules/safety/application/cases.js'],
  ['vouch_sms_cap_reached', '../../src/modules/identity/application/sms-budget.js'],
  // Phase 30 (owner fix 1)
  ['vouch_face_templates_pending', '../../src/modules/safety/application/path2.js'],
  ['vouch_face_templates_failed', '../../src/modules/safety/application/path2.js'],
  // Phase 32 (ADR 0145)
  ['vouch_face_cap_reached', '../../src/modules/safety/application/path2.js'],
  ['vouch_verification_reviews_pending', '../../src/modules/safety/application/path2.js'],
  ['vouch_verification_review_oldest_seconds', '../../src/modules/safety/application/path2.js'],
  ['vouch_grievances_overdue', '../../src/modules/safety/application/grievances.js'],
  // Phase 16 (ADRs 0054, 0055)
  ['vouch_interactions_written_total', '../../src/modules/discovery/application/interactions.js'],
  ['vouch_signals_dropped_total', '../../src/modules/discovery/application/interactions.js'],
  ['vouch_interactions_lag_seconds', '../../src/modules/discovery/application/interactions.js'],
  ['vouch_interactions_partition_bytes', '../../src/modules/discovery/application/interactions.js'],
  ['vouch_interactions_partition_rows', '../../src/modules/discovery/application/interactions.js'],
  // Phase 18
  ['vouch_radar_restrictions_review_pending', '../../src/modules/safety/adapters/wiring.js'],
  ['vouch_radar_sessions_total', '../../src/modules/radar/application/radar.js'],
  ['vouch_radar_waves_total', '../../src/modules/radar/application/radar.js'],
  ['vouch_radar_nearby_total', '../../src/modules/radar/application/radar.js'],
  ['vouch_radar_pings_total', '../../src/modules/radar/application/radar.js'],
  ['vouch_radar_anomalies_total', '../../src/modules/radar/application/radar.js'],
  // Phase 21 (ADRs 0087–0094)
  ['vouch_search_requests_total', '../../src/modules/search/application/search.js'],
  ['vouch_search_likes_total', '../../src/modules/search/application/search.js'],
  ['vouch_search_matches_total', '../../src/modules/search/application/search.js'],
  ['vouch_search_anomalies_total', '../../src/modules/search/application/search.js'],
  ['vouch_search_restrictions_total', '../../src/modules/search/application/search.js'],
  ['vouch_search_anomaly_queue', '../../src/modules/search/application/search.js'],
  ['vouch_search_people', '../../src/modules/search/application/search.js'],
  // Phase 23 (ADRs 0103–0112)
  ['vouch_events_created_total', '../../src/modules/events/application/events.js'],
  ['vouch_events_join_requests_total', '../../src/modules/events/application/joins.js'],
  ['vouch_events_address_opens_total', '../../src/modules/events/application/joins.js'],
  ['vouch_events_host_applications_total', '../../src/modules/events/application/hosts.js'],
  ['vouch_events_host_decisions_total', '../../src/modules/events/application/hosts.js'],
  ['vouch_events_decisions_total', '../../src/modules/events/application/staff.js'],
  ['vouch_events_ratings_total', '../../src/modules/events/application/ratings.js'],
  ['vouch_events_host_pauses_total', '../../src/modules/events/application/ratings.js'],
  ['vouch_events_host_restrictions_total', '../../src/modules/events/application/lifecycle.js'],
  ['vouch_events_pending_approvals', '../../src/modules/events/application/lifecycle.js'],
  ['vouch_events_high_risk_overdue', '../../src/modules/events/application/lifecycle.js'],
  ['vouch_events_open_flags', '../../src/modules/events/application/lifecycle.js'],
  ['vouch_events_unsafe_flags_overdue', '../../src/modules/events/application/lifecycle.js'],
  // Phase 22 (ADRs 0095–0102)
  ['vouch_chat_games_started_total', '../../src/modules/chat/application/games.js'],
  ['vouch_chat_games_ended_total', '../../src/modules/chat/application/games.js'],
  ['vouch_chat_game_invites_total', '../../src/modules/chat/application/games.js'],
  ['vouch_chat_game_skips_total', '../../src/modules/chat/application/games.js'],
  ['vouch_chat_games_open', '../../src/modules/chat/application/games.js'],
  ['vouch_chat_game_reports_total', '../../src/modules/chat/application/evidence.js'],
  // Phase 19
  ['vouch_gossip_posts_total', '../../src/modules/gossip/application/posts.js'],
  ['vouch_gossip_moderation_total', '../../src/modules/gossip/application/posts.js'],
  ['vouch_gossip_moderation_errors_total', '../../src/modules/gossip/application/posts.js'],
  ['vouch_gossip_reports_total', '../../src/modules/gossip/application/posts.js'],
  ['vouch_gossip_autohides_total', '../../src/modules/gossip/application/posts.js'],
  ['vouch_gossip_reactions_total', '../../src/modules/gossip/application/posts.js'],
  ['vouch_gossip_autorestrictions_total', '../../src/modules/gossip/application/posts.js'],
  ['vouch_gossip_urgent_queue', '../../src/modules/gossip/application/lifecycle.js'],
  ['vouch_gossip_review_queue', '../../src/modules/gossip/application/lifecycle.js'],
  ['vouch_gossip_hidden_posts', '../../src/modules/gossip/application/lifecycle.js'],
  ['vouch_gossip_oldest_held_seconds', '../../src/modules/gossip/application/lifecycle.js'],
  // Phase 20 (ADRs 0080–0086)
  ['vouch_profile_privacy_profiles', '../../src/modules/profiles/application/visibility.js'],
  [
    'vouch_profile_privacy_mode_switches_total',
    '../../src/modules/profiles/application/privacy.js',
  ],
  ['vouch_profile_privacy_moves_total', '../../src/modules/profiles/application/visibility.js'],
  [
    'vouch_profile_privacy_move_failures_total',
    '../../src/modules/profiles/application/visibility.js',
  ],
  ['vouch_profile_privacy_pending_moves', '../../src/modules/profiles/application/visibility.js'],
  [
    'vouch_profile_privacy_public_hidden_photos',
    '../../src/modules/profiles/application/visibility.js',
  ],
  ['vouch_profile_privacy_signed_urls_total', '../../src/modules/profiles/application/cards.js'],
  ['vouch_profile_privacy_card_views_total', '../../src/modules/profiles/application/cards.js'],
  ['vouch_profile_privacy_swipes_total', '../../src/modules/profiles/application/events.js'],
  ['vouch_profile_privacy_matches_total', '../../src/modules/profiles/application/events.js'],
  // Phase 17 (ADRs 0060–0062)
  ['vouch_taste_lag_seconds', '../../src/modules/discovery/application/taste.js'],
  ['vouch_taste_errors_total', '../../src/modules/discovery/application/taste.js'],
  ['vouch_taste_reloads_total', '../../src/modules/discovery/application/taste.js'],
  ['vouch_taste_redis_used_bytes', '../../src/modules/discovery/application/taste.js'],
  ['vouch_taste_snapshot_students', '../../src/modules/discovery/application/taste.js'],
  ['vouch_cf_model_usable', '../../src/modules/discovery/application/cf.js'],
  ['vouch_cf_model_age_seconds', '../../src/modules/discovery/application/cf.js'],
  ['vouch_cf_model_lift', '../../src/modules/discovery/application/cf.js'],
  ['vouch_cf_model_students', '../../src/modules/discovery/application/cf.js'],
  ['vouch_deck_cold_total', '../../src/modules/discovery/application/next-cards.js'],
  // Phase 24 (ADRs 0113–0120)
  ['vouch_profile_funnel', '../../src/modules/profiles/application/discovery-settings.js'],
  [
    'vouch_discovery_cluster_switches_total',
    '../../src/modules/profiles/application/discovery-settings.js',
  ],
  [
    'vouch_discovery_college_filter_changes_total',
    '../../src/modules/profiles/application/discovery-settings.js',
  ],
  [
    'vouch_discovery_auto_changed_total',
    '../../src/modules/profiles/application/discovery-settings.js',
  ],
  [
    'vouch_discovery_college_cluster_syncs_total',
    '../../src/modules/profiles/application/discovery-settings.js',
  ],
  ['vouch_deck_stale_discards_total', '../../src/modules/discovery/application/build-deck.js'],
  ['vouch_deck_build_failures_total', '../../src/modules/discovery/application/build-deck.js'],
  ['vouch_deck_build_seconds', '../../src/modules/discovery/application/build-deck.js'],
  [
    'vouch_recs_metrics_computed_timestamp_seconds',
    '../../src/modules/discovery/application/experiments.js',
  ],
  ['vouch_recs_active_students', '../../src/modules/discovery/application/experiments.js'],
  [
    'vouch_recs_good_conversations_per_student',
    '../../src/modules/discovery/application/experiments.js',
  ],
  ['vouch_recs_matches_per_100_likes', '../../src/modules/discovery/application/experiments.js'],
  ['vouch_recs_share_with_match', '../../src/modules/discovery/application/experiments.js'],
  ['vouch_recs_top_decile_like_share', '../../src/modules/discovery/application/experiments.js'],
  ['vouch_recs_return_d7', '../../src/modules/discovery/application/experiments.js'],
  ['vouch_recs_return_d30', '../../src/modules/discovery/application/experiments.js'],
  ['vouch_recs_reports_blocks_per_1000', '../../src/modules/discovery/application/experiments.js'],
  ['vouch_fairness_exposure_gini', '../../src/modules/discovery/application/experiments.js'],
  ['vouch_fairness_top10_like_share', '../../src/modules/discovery/application/experiments.js'],
  ['vouch_fairness_new_profile_ratio', '../../src/modules/discovery/application/experiments.js'],
]);

/** Every metric name the API exports, with histogram and counter series expanded. */
async function exportedMetrics() {
  const metrics = createMetrics();
  const ops = createOpsGauges({
    metrics,
    db: /** @type {any} */ ({ read: async () => [[{ lag: 1, unpublished: 1 }], [{ age: 1 }]] }),
    jobs: /** @type {any} */ ({
      queue: () => ({ getJobs: async () => [] }),
      deadLetterQueue: () => ({ getJobCounts: async () => ({ waiting: 0 }) }),
    }),
    queueNames: ['fast'],
    logger: /** @type {any} */ ({ warn: () => {} }),
    redis: { info: async () => 'used_memory:1\r\nmaxmemory:2\r\n' },
  });
  await ops.collect();
  metrics.observeHttp({ method: 'GET', route: '/x', statusCode: 500, seconds: 0.1 });
  metrics.observeUseCase('identity.x', 'ok', 0.1);
  metrics.countShed('http', 'in_flight');
  const names = new Set();
  for (const metric of await metrics.registry.getMetricsAsJSON()) {
    for (const value of metric.values)
      names.add(/** @type {any} */ (value).metricName ?? metric.name);
    names.add(metric.name);
  }
  for (const [name, file] of MODULE_GAUGES) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed source files
    expect(await readFile(new URL(file, import.meta.url), 'utf8')).toContain(`'${name}'`);
    names.add(name);
    // A histogram exports three series.
    if (name === 'vouch_deck_build_seconds')
      for (const suffix of ['_bucket', '_count', '_sum']) names.add(`${name}${suffix}`);
  }
  return names;
}

/** @param {string} expr */
const metricsIn = (expr) =>
  [...expr.matchAll(/\b((?:vouch|http|usecase|process|nodejs)_[a-z0-9_]+)\b/g)].map((m) => m[1]);

describe('Grafana as code (Phase 15)', () => {
  it('the committed JSON matches build.js (run node infra/grafana/build.js)', async () => {
    for (const [name, model] of allDashboards()) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed names
      const file = JSON.parse(await readFile(new URL(`dashboards/${name}`, GRAFANA), 'utf8'));
      expect(file, name).toEqual(JSON.parse(JSON.stringify(model)));
    }
  });

  it('every dashboard query and alert uses only metrics the API exports', async () => {
    const exported = await exportedMetrics();
    const exprs = [
      ...[...allDashboards().values()].flatMap((d) =>
        d.panels.flatMap((p) => p.targets.map((t) => t.expr)),
      ),
      ...ALERTS.map((a) => a.expr),
    ];
    const unknown = new Set(exprs.flatMap(metricsIn).filter((name) => !exported.has(name)));
    expect([...unknown]).toEqual([]);
    expect(exprs.length).toBeGreaterThan(60);
  });

  it('alerts cover the launch list, on production only, routed to the contact point', () => {
    const group = alertRuleGroup({
      datasourceUid: 'prom',
      folderUid: 'vouch',
      contactPoint: 'Owner',
    });
    const titles = group.rules.map((r) => r.title).join(' | ');
    for (const needed of [
      '5xx above 2%',
      'Outbox lag',
      'Dead-letter',
      'Redis memory above 70%',
      'Backup older than 26 hours',
      'Overload sheds',
      'Radar nearby p95 above 800 ms',
      'Radar 5xx above 2%',
      'Radar restriction review queue above 10',
      'Search p95 above 800 ms',
      'Search anomaly review queue above 10',
      // Phase 32
      'Held account waiting for a moderator over 30 minutes',
      'Face checks paused: FACE_DAILY_CAP reached',
    ]) {
      expect(titles).toContain(needed);
    }
    for (const rule of group.rules) {
      expect(rule.data[0]?.model.expr).toContain('job="vouch-production"');
      expect(rule.notification_settings.receiver).toBe('Owner');
    }
  });

  it('sync uploads the folder, every dashboard and the rule group, with the token in a header only', async () => {
    /** @type {{ method: string, url: string, body: any, auth: string }[]} */
    const calls = [];
    /** @type {typeof fetch} */
    const fakeFetch = async (input, init = {}) => {
      const headers = /** @type {Record<string, string>} */ (init.headers ?? {});
      calls.push({
        method: init.method ?? 'GET',
        url: String(input),
        body: init.body ? JSON.parse(String(init.body)) : null,
        auth: headers.authorization,
      });
      if (String(input).endsWith('/api/folders/vouch')) return new Response('{}', { status: 404 });
      if (String(input).endsWith('/api/v1/provisioning/contact-points')) {
        return Response.json([
          { name: 'Owner', type: 'email', settings: { addresses: 'ops@vouch.test' } },
        ]);
      }
      return new Response('{}', { status: 200 });
    };
    const sync = createGrafanaSync({
      url: 'https://stack.grafana.net/',
      token: 'glsa_x',
      datasourceUid: 'prom',
      contactPoint: 'Owner',
      fetch: fakeFetch,
    });
    await sync.syncAll();
    expect(calls.filter((c) => c.url.endsWith('/api/dashboards/db'))).toHaveLength(19);
    expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/api/folders'))).toBe(true);
    const rules = calls.find((c) => c.method === 'PUT');
    expect(rules?.url).toBe(
      'https://stack.grafana.net/api/v1/provisioning/folder/vouch/rule-groups/vouch-production',
    );
    expect(rules?.body.rules[0].data[0].datasourceUid).toBe('prom');
    expect(calls.every((c) => c.auth === 'Bearer glsa_x' && !c.url.includes('glsa_x'))).toBe(true);
  });

  describe('sync refuses a contact point that cannot deliver (Phase 27)', () => {
    /** @param {any[]} points */
    const syncWith = (points, contactPoint = 'Owner') => {
      /** @type {string[]} */
      const writes = [];
      /** @type {typeof fetch} */
      const fakeFetch = async (input, init = {}) => {
        if ((init.method ?? 'GET') !== 'GET') writes.push(String(input));
        if (String(input).endsWith('/contact-points')) return Response.json(points);
        return new Response('{}', { status: 200 });
      };
      const sync = createGrafanaSync({
        url: 'https://stack.grafana.net',
        token: 'glsa_x',
        datasourceUid: 'prom',
        contactPoint,
        fetch: fakeFetch,
      });
      return { sync, writes };
    };
    const defaultEmail = {
      name: 'grafana-default-email',
      type: 'email',
      settings: { addresses: '<example@email.com>' },
    };

    it('a placeholder name is refused before calling Grafana', async () => {
      for (const name of ['${CONTACT_POINT}', '<contact point name>', 'changeme', '']) {
        expect(isPlaceholderContactPoint(name)).toBe(true);
        const { sync, writes } = syncWith([], name);
        await expect(sync.syncAll()).rejects.toThrow(/placeholder.*alerts-setup\.md/);
        expect(writes).toEqual([]);
      }
      expect(isPlaceholderContactPoint('Owner email')).toBe(false);
    });

    it('a missing contact point is named, with the ones that exist, and nothing is uploaded', async () => {
      const { sync, writes } = syncWith([defaultEmail]);
      await expect(sync.syncAll()).rejects.toThrow(
        /"Owner" does not exist in Grafana \(found: grafana-default-email\)/,
      );
      await expect(sync.testAlert()).rejects.toThrow(/does not exist/);
      expect(writes).toEqual([]);
    });

    it('the default example address or an incomplete Telegram point is refused', async () => {
      const { sync } = syncWith([{ ...defaultEmail, name: 'Owner' }]);
      await expect(sync.syncAll()).rejects.toThrow(/placeholder address/);
      expect(contactPointProblem({ type: 'email', settings: { addresses: '' } })).toMatch(
        /no addresses/,
      );
      expect(contactPointProblem({ type: 'telegram', settings: { chatid: '-100' } })).toMatch(
        /bot token/,
      );
      expect(
        contactPointProblem({ type: 'telegram', settings: {}, secureFields: { bottoken: true } }),
      ).toMatch(/chat id/);
    });

    it('a real email or Telegram contact point passes', async () => {
      const telegram = {
        name: 'Owner',
        type: 'telegram',
        settings: { chatid: '-1001234', bottoken: '[REDACTED]' },
      };
      const { sync, writes } = syncWith([defaultEmail, telegram]);
      await sync.syncAll();
      expect(writes.length).toBeGreaterThan(0);
      expect(
        contactPointProblem({ type: 'email', settings: { addresses: 'a@vouch.in;b@vouch.in' } }),
      ).toBeNull();
    });
  });
});
