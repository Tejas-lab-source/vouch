// @ts-check
/**
 * Grafana dashboards and alert rules as code (Phase 15). `node infra/grafana/build.js` writes
 * the JSON next to this file (committed, so changes are reviewed); `sync.js` uploads them to
 * Grafana Cloud. Every query uses only metrics the API exports (checked by a test).
 *
 * Grafana Cloud scrapes `/internal/metrics` with two Metrics Endpoint jobs named
 * `vouch-staging` and `vouch-production`; that name is the `job` label used here.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export const MODULES = /** @type {const} */ ([
  'identity',
  'profiles',
  'media',
  'safety',
  'discovery',
  'matching',
  'chat',
  'notifications',
  'admin',
]);
export const PRODUCTION_JOB = 'vouch-production';
const DS = { type: 'prometheus', uid: '${datasource}' };
/** User traffic only: health checks and the scrape itself are excluded. */
const USER_ROUTES = 'route!~"/health|/ready|/internal/metrics"';
const J = 'job=~"$job"';

/**
 * @typedef {{ title: string, exprs: [string, string][], unit?: string, type?: 'timeseries' | 'stat', w?: number, thresholds?: number[] }} PanelSpec
 */

/** @param {PanelSpec[]} specs */
function layout(specs) {
  let x = 0;
  let y = 0;
  return specs.map((spec, index) => {
    const w = spec.w ?? 12;
    const h = spec.type === 'stat' ? 5 : 8;
    if (x + w > 24) {
      x = 0;
      y += 8;
    }
    const panel = {
      id: index + 1,
      type: spec.type ?? 'timeseries',
      title: spec.title,
      datasource: DS,
      gridPos: { x, y, w, h },
      targets: spec.exprs.map(([expr, legendFormat], i) => ({
        refId: String.fromCharCode(65 + i),
        datasource: DS,
        expr,
        legendFormat,
      })),
      fieldConfig: {
        defaults: {
          unit: spec.unit ?? 'short',
          ...(spec.thresholds
            ? {
                thresholds: {
                  mode: 'absolute',
                  steps: [
                    { color: 'green', value: null },
                    ...spec.thresholds.map((value, i) => ({
                      color: i === 0 ? 'orange' : 'red',
                      value,
                    })),
                  ],
                },
              }
            : {}),
        },
        overrides: [],
      },
      options: {},
    };
    x += w;
    return panel;
  });
}

/** @param {string} uid @param {string} title @param {PanelSpec[]} specs */
function dashboard(uid, title, specs) {
  return {
    uid,
    title,
    tags: ['vouch'],
    timezone: 'browser',
    schemaVersion: 39,
    refresh: '1m',
    time: { from: 'now-6h', to: 'now' },
    templating: {
      list: [
        { name: 'datasource', label: 'Data source', type: 'datasource', query: 'prometheus' },
        {
          name: 'job',
          label: 'Environment',
          type: 'query',
          datasource: DS,
          query: 'label_values(process_cpu_user_seconds_total, job)',
          current: { text: PRODUCTION_JOB, value: PRODUCTION_JOB },
          refresh: 1,
        },
      ],
    },
    panels: layout(specs),
  };
}

/** The system overview: traffic, errors, latency, saturation, the event bus and backups. */
export function overviewDashboard() {
  return dashboard('vouch-overview', 'Vouch — system overview', [
    {
      title: 'Requests per second by status',
      exprs: [
        [
          `sum by (status_code) (rate(http_request_duration_seconds_count{${J},${USER_ROUTES}}[5m]))`,
          '{{status_code}}',
        ],
      ],
      unit: 'reqps',
    },
    {
      title: '5xx share of requests (alert above 2%)',
      exprs: [
        [
          `sum(rate(http_requests_errors_total{${J},${USER_ROUTES}}[5m])) / clamp_min(sum(rate(http_request_duration_seconds_count{${J},${USER_ROUTES}}[5m])), 1e-9)`,
          '5xx share',
        ],
      ],
      unit: 'percentunit',
      thresholds: [0.01, 0.02],
    },
    {
      title: 'HTTP p95 latency by route (SLO 300 ms; step-down needs < 150 ms)',
      exprs: [
        [
          `histogram_quantile(0.95, sum by (le, route) (rate(http_request_duration_seconds_bucket{${J},${USER_ROUTES}}[5m])))`,
          '{{route}}',
        ],
      ],
      unit: 's',
    },
    {
      title: 'Event-loop lag p99 (step-down needs < 100 ms)',
      exprs: [[`max(nodejs_eventloop_lag_p99_seconds{${J}})`, 'p99']],
      unit: 's',
      thresholds: [0.1, 0.25],
    },
    {
      title: 'CPU (share of one core; step-down needs < 40% at peak)',
      exprs: [[`sum(rate(process_cpu_seconds_total{${J}}[5m]))`, 'cpu']],
      unit: 'percentunit',
      thresholds: [0.4, 0.8],
    },
    {
      title: 'Memory (step-down needs RSS < 400 MB)',
      exprs: [
        [`max(process_resident_memory_bytes{${J}})`, 'rss'],
        [`max(nodejs_heap_size_used_bytes{${J}})`, 'heap used'],
      ],
      unit: 'bytes',
    },
    {
      title: 'Overload sheds (503 and refused sockets)',
      exprs: [
        [`sum by (kind, reason) (increase(vouch_shed_total{${J}}[5m]))`, '{{kind}} {{reason}}'],
      ],
    },
    {
      title: 'Outbox: lag and backlog (alert above 60 s)',
      exprs: [
        [`max(vouch_outbox_lag_seconds{${J}})`, 'lag (s)'],
        [`max(vouch_outbox_unpublished{${J}})`, 'unpublished'],
      ],
    },
    {
      title: 'Oldest waiting job by queue',
      exprs: [[`max by (queue) (vouch_queue_oldest_waiting_seconds{${J}})`, '{{queue}}']],
      unit: 's',
    },
    {
      title: 'Dead-letter jobs by queue (alert above 0)',
      exprs: [[`max by (queue) (vouch_dead_letter_jobs{${J}})`, '{{queue}}']],
    },
    {
      title: 'Redis memory (alert above 70%)',
      exprs: [[`max(vouch_redis_memory_ratio{${J}})`, 'used / max']],
      unit: 'percentunit',
      type: 'stat',
      w: 6,
      thresholds: [0.6, 0.7],
    },
    {
      title: 'Newest backup age (alert above 26 h)',
      exprs: [[`max(vouch_backup_age_seconds{${J}})`, 'age']],
      unit: 's',
      type: 'stat',
      w: 6,
      thresholds: [86400, 93600],
    },
    {
      title: 'Consistency violations (nightly check)',
      exprs: [[`sum(vouch_consistency_violations{${J}})`, 'violations']],
      type: 'stat',
      w: 6,
      thresholds: [1],
    },
    {
      title: 'Photos in review over 48 h',
      exprs: [[`max(vouch_photo_reviews_overdue{${J}})`, 'overdue']],
      type: 'stat',
      w: 6,
      thresholds: [1, 20],
    },
  ]);
}

/** One dashboard per module: its use cases' rate, errors and latency. @param {string} module */
export function moduleDashboard(module) {
  const U = `usecase=~"${module}\\\\..*"`;
  return dashboard(`vouch-${module}`, `Vouch — ${module}`, [
    {
      title: 'Use cases per second',
      exprs: [
        [`sum by (usecase) (rate(usecase_duration_seconds_count{${J},${U}}[5m]))`, '{{usecase}}'],
      ],
      unit: 'ops',
    },
    {
      title: 'Failed use cases per second',
      exprs: [
        [
          `sum by (usecase) (rate(usecase_duration_seconds_count{${J},${U},outcome="error"}[5m]))`,
          '{{usecase}}',
        ],
      ],
      unit: 'ops',
    },
    {
      title: 'Use-case p95 latency',
      exprs: [
        [
          `histogram_quantile(0.95, sum by (le, usecase) (rate(usecase_duration_seconds_bucket{${J},${U}}[5m])))`,
          '{{usecase}}',
        ],
      ],
      unit: 's',
    },
    {
      title: 'Use-case p50 latency',
      exprs: [
        [
          `histogram_quantile(0.5, sum by (le, usecase) (rate(usecase_duration_seconds_bucket{${J},${U}}[5m])))`,
          '{{usecase}}',
        ],
      ],
      unit: 's',
    },
    {
      title: `Events waiting for ${module} (evt.${module} queue)`,
      exprs: [
        [`max(vouch_queue_oldest_waiting_seconds{${J},queue="evt.${module}"})`, 'oldest waiting'],
      ],
      unit: 's',
    },
    {
      title: `Dead-lettered ${module} events`,
      exprs: [[`max(vouch_dead_letter_jobs{${J},queue="evt.${module}"})`, 'dead letters']],
    },
  ]);
}

/** Radar routes (Phase 18): Radar writes no request logs, so these metrics are the record. */
const RADAR_ROUTES = 'route=~"/v1/radar/.*|/v1/me/radar.*"';

/**
 * Phase 18 (ADRs 0064 to 0071): "Radar". Request rate, status codes, p95 latency per route, 5xx
 * and 503 sheds on the Radar routes, plus what Radar itself counts and the restriction review
 * queue. No position, cell or person appears in any metric label.
 */
export function radarDashboard() {
  return dashboard('vouch-radar', 'Vouch — Radar', [
    {
      title: 'Radar requests per second by route',
      exprs: [
        [
          `sum by (route) (rate(http_request_duration_seconds_count{${J},${RADAR_ROUTES}}[5m]))`,
          '{{route}}',
        ],
      ],
      unit: 'reqps',
    },
    {
      title: 'Radar requests per second by status code',
      exprs: [
        [
          `sum by (status_code) (rate(http_request_duration_seconds_count{${J},${RADAR_ROUTES}}[5m]))`,
          '{{status_code}}',
        ],
      ],
      unit: 'reqps',
    },
    {
      title: 'GET /v1/radar/nearby p95 latency (alert above 800 ms)',
      exprs: [
        [
          `histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket{${J},route="/v1/radar/nearby"}[5m])))`,
          'nearby p95',
        ],
      ],
      unit: 's',
      thresholds: [0.5, 0.8],
    },
    {
      title: 'p95 latency by Radar route',
      exprs: [
        [
          `histogram_quantile(0.95, sum by (le, route) (rate(http_request_duration_seconds_bucket{${J},${RADAR_ROUTES}}[5m])))`,
          '{{route}}',
        ],
      ],
      unit: 's',
    },
    {
      title: 'Radar 5xx share (alert above 2%)',
      exprs: [
        [
          `sum(rate(http_requests_errors_total{${J},${RADAR_ROUTES}}[5m])) / clamp_min(sum(rate(http_request_duration_seconds_count{${J},${RADAR_ROUTES}}[5m])), 1e-9)`,
          '5xx share',
        ],
      ],
      unit: 'percentunit',
      thresholds: [0.01, 0.02],
    },
    {
      title: 'Radar 503s per second (overload sheds) and all sheds',
      exprs: [
        [
          `sum(rate(http_request_duration_seconds_count{${J},${RADAR_ROUTES},status_code="503"}[5m]))`,
          'Radar 503',
        ],
        [`sum by (reason) (rate(vouch_shed_total{${J}}[5m]))`, 'shed {{reason}}'],
      ],
      unit: 'ops',
    },
    {
      title: 'Sessions, waves and lists served per second',
      exprs: [
        [`sum(rate(vouch_radar_sessions_total{${J}}[5m]))`, 'sessions started'],
        [`sum(rate(vouch_radar_waves_total{${J}}[5m]))`, 'waves counted'],
        [`sum(rate(vouch_radar_nearby_total{${J}}[5m]))`, 'lists served'],
      ],
      unit: 'ops',
    },
    {
      title: 'Positions received per second, by result; anomalies',
      exprs: [
        [`sum by (result) (rate(vouch_radar_pings_total{${J}}[5m]))`, 'pings {{result}}'],
        [`sum(rate(vouch_radar_anomalies_total{${J}}[5m]))`, 'anomalies'],
      ],
      unit: 'ops',
    },
    {
      title: 'Restrictions waiting for review (alert above 10)',
      exprs: [[`max(vouch_radar_restrictions_review_pending{${J}})`, 'pending review']],
      thresholds: [5, 10],
    },
    {
      title: 'Redis memory share (alert above 70%)',
      exprs: [[`max(vouch_redis_memory_ratio{${J}})`, 'Redis memory']],
      unit: 'percentunit',
      thresholds: [0.5, 0.7],
    },
  ]);
}

/** Events routes (Phase 23): no request logs, so these metrics are the record. */
const EVENTS_ROUTES = 'route=~"/v1/events.*|/v1/me/host.*|/v1/me/event-settings"';

/**
 * Phase 23 (ADRs 0103 to 0112): "Events". Request rate and status codes, p95 of the event list,
 * events created, join requests by outcome, private-address opens, host applications and
 * decisions, ratings, automatic host pauses and the review queues (pending approvals, high-risk
 * waiting more than a day, open "felt unsafe" flags). No title, address or person in any label.
 */
export function eventsDashboard() {
  return dashboard('vouch-events', 'Vouch — Events', [
    {
      title: 'Events requests per second by status code',
      exprs: [
        [
          `sum by (status_code) (rate(http_request_duration_seconds_count{${J},${EVENTS_ROUTES}}[5m]))`,
          '{{status_code}}',
        ],
      ],
      unit: 'ops',
    },
    {
      title: 'GET /v1/events p95 latency (alert above 800 ms)',
      exprs: [
        [
          `histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket{${J},route="/v1/events"}[5m])))`,
          'p95',
        ],
      ],
      unit: 's',
      thresholds: [0.5, 0.8],
    },
    {
      title: 'Events created per hour by tier and routing (live or held for approval)',
      exprs: [
        [
          `sum by (tier, outcome) (increase(vouch_events_created_total{${J}}[1h]))`,
          '{{tier}} {{outcome}}',
        ],
      ],
    },
    {
      title: 'Join requests per hour by outcome',
      exprs: [
        [`sum by (outcome) (increase(vouch_events_join_requests_total{${J}}[1h]))`, '{{outcome}}'],
      ],
    },
    {
      title: 'Private addresses opened per hour',
      exprs: [[`sum(increase(vouch_events_address_opens_total{${J}}[1h]))`, 'opens']],
    },
    {
      title: 'Host applications and decisions per day',
      exprs: [
        [
          `sum by (type) (increase(vouch_events_host_applications_total{${J}}[1d]))`,
          'applied {{type}}',
        ],
        [
          `sum by (status) (increase(vouch_events_host_decisions_total{${J}}[1d]))`,
          'host {{status}}',
        ],
        [
          `sum by (decision) (increase(vouch_events_decisions_total{${J}}[1d]))`,
          'event {{decision}}',
        ],
      ],
    },
    {
      title: 'Ratings per hour; hosts paused (automatic and by restriction)',
      exprs: [
        [`sum(increase(vouch_events_ratings_total{${J}}[1h]))`, 'ratings'],
        [`sum by (why) (increase(vouch_events_host_pauses_total{${J}}[1d]))`, 'auto-pause {{why}}'],
        [`sum(increase(vouch_events_host_restrictions_total{${J}}[1d]))`, 'restrictions'],
      ],
    },
    {
      title: 'Events waiting for an admin (alert: high-risk over 24 hours)',
      exprs: [
        [`max(vouch_events_pending_approvals{${J}})`, 'pending'],
        [`max(vouch_events_high_risk_overdue{${J}})`, 'high-risk over 24 h'],
      ],
      thresholds: [5, 10],
    },
    {
      title: '"Felt unsafe" and rating flags (alert: any unreviewed over 2 hours)',
      exprs: [
        [`max(vouch_events_open_flags{${J}})`, 'open flags'],
        [`max(vouch_events_unsafe_flags_overdue{${J}})`, 'felt unsafe over 2 h'],
      ],
      thresholds: [1, 3],
    },
  ]);
}

/** Search routes (Phase 21): no request logs, so these metrics are the record. */
const SEARCH_ROUTES = 'route=~"/v1/search/.*|/v1/me/search.*"';

/**
 * Phase 21 (ADRs 0087 to 0094): "Search". Request rate and status codes, p95 of the search call,
 * searches by outcome and the zero-result share, likes and matches that began in Search, abuse
 * flags by kind, automatic restrictions and the anomaly review queue. No query, filter or person
 * appears in any label.
 */
export function searchDashboard() {
  return dashboard('vouch-search', 'Vouch — Search', [
    {
      title: 'Search requests per second by route',
      exprs: [
        [
          `sum by (route) (rate(http_request_duration_seconds_count{${J},${SEARCH_ROUTES}}[5m]))`,
          '{{route}}',
        ],
      ],
      unit: 'ops',
    },
    {
      title: 'Search requests per second by status code',
      exprs: [
        [
          `sum by (status_code) (rate(http_request_duration_seconds_count{${J},${SEARCH_ROUTES}}[5m]))`,
          '{{status_code}}',
        ],
      ],
      unit: 'ops',
    },
    {
      title: 'GET /v1/search/people p95 latency (alert above 800 ms)',
      exprs: [
        [
          `histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket{${J},route="/v1/search/people"}[5m])))`,
          'p95',
        ],
      ],
      unit: 's',
      thresholds: [0.5, 0.8],
    },
    {
      title: 'p95 latency by Search route',
      exprs: [
        [
          `histogram_quantile(0.95, sum by (le, route) (rate(http_request_duration_seconds_bucket{${J},${SEARCH_ROUTES}}[5m])))`,
          '{{route}}',
        ],
      ],
      unit: 's',
    },
    {
      title: 'Searches per second by outcome (hit, empty, invalid, limited)',
      exprs: [[`sum by (outcome) (rate(vouch_search_requests_total{${J}}[5m]))`, '{{outcome}}']],
      unit: 'ops',
    },
    {
      title: 'Zero-result share of valid searches',
      exprs: [
        [
          `sum(rate(vouch_search_requests_total{${J},outcome="empty"}[15m])) / clamp_min(sum(rate(vouch_search_requests_total{${J},outcome=~"hit|empty"}[15m])), 1e-9)`,
          'zero results',
        ],
      ],
      unit: 'percentunit',
    },
    {
      title: 'Likes and matches that began in Search, per hour',
      exprs: [
        [`sum(increase(vouch_search_likes_total{${J}}[1h]))`, 'likes counted'],
        [`sum(increase(vouch_search_matches_total{${J}}[1h]))`, 'matches'],
      ],
    },
    {
      title: 'Abuse flags per hour by kind; automatic restrictions',
      exprs: [
        [`sum by (kind) (increase(vouch_search_anomalies_total{${J}}[1h]))`, 'flag {{kind}}'],
        [`sum(increase(vouch_search_restrictions_total{${J}}[1h]))`, 'restrictions'],
      ],
    },
    {
      title: 'Anomalies waiting for review (alert above 10 for 1 hour)',
      exprs: [[`max(vouch_search_anomaly_queue{${J}})`, 'open']],
      thresholds: [5, 10],
    },
    {
      title: 'Who can find people, by choice (people, not searches)',
      exprs: [[`max by (mode) (vouch_search_people{${J}})`, '{{mode}}']],
    },
    {
      title: 'Search 5xx share (alert above 2%)',
      exprs: [
        [
          `sum(rate(http_requests_errors_total{${J},${SEARCH_ROUTES}}[5m])) / clamp_min(sum(rate(http_request_duration_seconds_count{${J},${SEARCH_ROUTES}}[5m])), 1e-9)`,
          '5xx share',
        ],
      ],
      unit: 'percentunit',
      thresholds: [0.01, 0.02],
    },
  ]);
}

/** Gossip routes (Phase 19): no request logs, so these metrics are the record. */
const GOSSIP_ROUTES = 'route=~"/v1/gossip.*|/v1/me/gossip.*"';

/**
 * Phase 19 (ADRs 0072 to 0078): "Gossip". What was submitted, blocked, held and published, by
 * category; the text-moderation provider's errors and timeouts; the review and urgent queues and
 * how long the oldest post has waited. No post, text or person appears in any label.
 */
export function gossipDashboard() {
  return dashboard('vouch-gossip', 'Vouch — Gossip', [
    {
      title: 'Posts submitted per second, by first outcome and category',
      exprs: [
        [
          `sum by (outcome, category) (rate(vouch_gossip_posts_total{${J}}[5m]))`,
          '{{outcome}} {{category}}',
        ],
      ],
      unit: 'ops',
    },
    {
      title: 'Layer 2 outcomes per second (live, held, blocked)',
      exprs: [
        [
          `sum by (outcome, reason) (rate(vouch_gossip_moderation_total{${J}}[5m]))`,
          '{{outcome}} {{reason}}',
        ],
      ],
      unit: 'ops',
    },
    {
      title: 'Moderation provider errors per second, by kind (timeouts, 429, quota, malformed)',
      exprs: [[`sum by (kind) (rate(vouch_gossip_moderation_errors_total{${J}}[5m]))`, '{{kind}}']],
      unit: 'ops',
    },
    {
      title: 'Moderation provider error share (alert above 5%)',
      exprs: [
        [
          `sum(rate(vouch_gossip_moderation_errors_total{${J}}[15m])) / clamp_min(sum(rate(vouch_gossip_moderation_total{${J}}[15m])) + sum(rate(vouch_gossip_moderation_errors_total{${J}}[15m])), 1e-9)`,
          'error share',
        ],
      ],
      unit: 'percentunit',
      thresholds: [0.02, 0.05],
    },
    {
      title: 'URGENT queue (alert: above 0 for 15 minutes)',
      exprs: [[`max(vouch_gossip_urgent_queue{${J}})`, 'urgent posts waiting']],
      thresholds: [1, 1],
    },
    {
      title: 'Review queue (alert: above 20 for 1 hour) and hidden live posts',
      exprs: [
        [`max(vouch_gossip_review_queue{${J}})`, 'held for review'],
        [`max(vouch_gossip_hidden_posts{${J}})`, 'hidden live posts'],
      ],
      thresholds: [10, 20],
    },
    {
      title: 'Time the oldest held post has waited',
      exprs: [[`max(vouch_gossip_oldest_held_seconds{${J}})`, 'oldest held']],
      unit: 's',
    },
    {
      title: 'Reports, automatic hides, reactions and automatic restrictions per second',
      exprs: [
        [`sum(rate(vouch_gossip_reports_total{${J}}[5m]))`, 'reports'],
        [`sum(rate(vouch_gossip_autohides_total{${J}}[5m]))`, 'auto-hides'],
        [`sum(rate(vouch_gossip_reactions_total{${J}}[5m]))`, 'reactions'],
        [`sum(rate(vouch_gossip_autorestrictions_total{${J}}[5m]))`, 'auto-restrictions'],
      ],
      unit: 'ops',
    },
    {
      title: 'Gossip requests per second by status code',
      exprs: [
        [
          `sum by (status_code) (rate(http_request_duration_seconds_count{${J},${GOSSIP_ROUTES}}[5m]))`,
          '{{status_code}}',
        ],
      ],
      unit: 'reqps',
    },
    {
      title: 'Gossip p95 latency by route',
      exprs: [
        [
          `histogram_quantile(0.95, sum by (le, route) (rate(http_request_duration_seconds_bucket{${J},${GOSSIP_ROUTES}}[5m])))`,
          '{{route}}',
        ],
      ],
      unit: 's',
    },
  ]);
}

/**
 * Phase 16 (ADRs 0054, 0055): "Recommendations — ingestion". How many interaction rows are
 * written, how many client signals are refused and why, how far behind the consumer is, and how
 * big each monthly partition has grown.
 */
export function recommendationsIngestionDashboard() {
  return dashboard('vouch-recs-ingestion', 'Vouch — recommendations ingestion', [
    {
      title: 'Interaction rows written per second, by kind',
      exprs: [[`sum by (kind) (rate(vouch_interactions_written_total{${J}}[5m]))`, '{{kind}}']],
      unit: 'ops',
    },
    {
      title: 'Client signals dropped per second, by reason',
      exprs: [[`sum by (reason) (rate(vouch_signals_dropped_total{${J}}[5m]))`, '{{reason}}']],
      unit: 'ops',
    },
    {
      title: 'Signals route per second and p95 latency',
      exprs: [
        [
          `sum(rate(usecase_duration_seconds_count{${J},usecase="discovery.postSignals"}[5m]))`,
          'requests per second',
        ],
        [
          `histogram_quantile(0.95, sum by (le) (rate(usecase_duration_seconds_bucket{${J},usecase="discovery.postSignals"}[5m])))`,
          'p95 seconds',
        ],
      ],
    },
    {
      title: 'Consumer lag (newest handled event)',
      exprs: [[`max(vouch_interactions_lag_seconds{${J}})`, 'seconds behind']],
      unit: 's',
    },
    {
      title: 'Events waiting for discovery (evt.discovery queue)',
      exprs: [
        [`max(vouch_queue_oldest_waiting_seconds{${J},queue="evt.discovery"})`, 'oldest waiting'],
        [`max(vouch_dead_letter_jobs{${J},queue="evt.discovery"})`, 'dead letters'],
      ],
    },
    {
      title: 'Partition size (bytes)',
      exprs: [[`max by (partition) (vouch_interactions_partition_bytes{${J}})`, '{{partition}}']],
      unit: 'bytes',
    },
    {
      title: 'Partition rows (estimate)',
      exprs: [[`max by (partition) (vouch_interactions_partition_rows{${J}})`, '{{partition}}']],
    },
  ]);
}

/**
 * The Recommendations dashboard (Phase 17, Stage 4, ADR 0062): the quality metrics per variant,
 * the fairness numbers, deck build time and fallbacks, the learning and model gauges, and
 * ingestion. The per-variant metrics are gauges the daily job sets from `recs_metrics_daily`.
 */
export function recommendationsDashboard() {
  return dashboard('vouch-recommendations', 'Vouch — recommendations', [
    {
      title: 'Good conversations per active student, 7 days (main metric)',
      exprs: [
        [`max by (variant) (vouch_recs_good_conversations_per_student{${J}})`, '{{variant}}'],
      ],
    },
    {
      title: 'Matches per 100 likes, 7 days',
      exprs: [[`max by (variant) (vouch_recs_matches_per_100_likes{${J}})`, '{{variant}}']],
    },
    {
      title: 'Share of active students with a match, 7 days',
      exprs: [[`max by (variant) (vouch_recs_share_with_match{${J}})`, '{{variant}}']],
      unit: 'percentunit',
    },
    {
      title: 'Share of likes to the top 10% of profiles (guardrail)',
      exprs: [[`max by (variant) (vouch_recs_top_decile_like_share{${J}})`, '{{variant}}']],
      unit: 'percentunit',
    },
    {
      title: 'New students back within 7 and 30 days',
      exprs: [
        [`max by (variant) (vouch_recs_return_d7{${J}})`, '7 days {{variant}}'],
        [`max by (variant) (vouch_recs_return_d30{${J}})`, '30 days {{variant}}'],
      ],
      unit: 'percentunit',
    },
    {
      title: 'Reports and blocks per 1,000 cards shown (guardrail)',
      exprs: [[`max by (variant) (vouch_recs_reports_blocks_per_1000{${J}})`, '{{variant}}']],
    },
    {
      title: 'Active students, 7 days',
      exprs: [[`max by (variant) (vouch_recs_active_students{${J}})`, '{{variant}}']],
    },
    {
      title: 'Deck build p95 by variant (target 300 ms)',
      exprs: [
        [
          `histogram_quantile(0.95, sum by (le, variant) (rate(vouch_deck_build_seconds_bucket{${J}}[10m])))`,
          '{{variant}}',
        ],
      ],
      unit: 's',
      thresholds: [0.3, 0.6],
    },
    {
      title: 'Decks served from the cold path per second (fallback)',
      exprs: [[`sum(rate(vouch_deck_cold_total{${J}}[5m]))`, 'cold decks']],
      unit: 'ops',
    },
    {
      title: 'Taste update lag (target under 5 s) and Redis memory in use',
      exprs: [
        [`max(vouch_taste_lag_seconds{${J}})`, 'lag (s)'],
        [`max(vouch_taste_redis_used_bytes{${J}})`, 'Redis bytes'],
      ],
    },
    {
      title: 'Taste counter errors and reloads per minute',
      exprs: [
        [`sum(rate(vouch_taste_errors_total{${J}}[5m])) * 60`, 'errors'],
        [`sum(rate(vouch_taste_reloads_total{${J}}[5m])) * 60`, 'reloads from Postgres'],
      ],
    },
    {
      title: 'Collaborative filtering: model in use (1 = yes) and age',
      exprs: [
        [`max(vouch_cf_model_usable{${J}})`, 'usable'],
        [`max(vouch_cf_model_age_seconds{${J}}) / 86400`, 'age (days)'],
      ],
    },
    {
      title: 'Newest model: offline NDCG lift over R4, and students',
      exprs: [
        [`max(vouch_cf_model_lift{${J}})`, 'lift'],
        [`max(vouch_cf_model_students{${J}})`, 'students'],
      ],
    },
    {
      title: 'Daily metrics job: hours since it last ran (alert above 30)',
      exprs: [
        [`(time() - max(vouch_recs_metrics_computed_timestamp_seconds{${J}})) / 3600`, 'hours'],
      ],
      thresholds: [26, 30],
    },
    {
      title: 'Fairness (last monthly report): exposure Gini, top-10% like share, new-profile ratio',
      exprs: [
        [`max(vouch_fairness_exposure_gini{${J}})`, 'exposure Gini'],
        [`max(vouch_fairness_top10_like_share{${J}})`, 'top 10% like share'],
        [`max(vouch_fairness_new_profile_ratio{${J}})`, 'new / others exposure'],
      ],
    },
    {
      title: 'Ingestion: interaction rows per second and consumer lag',
      exprs: [
        [`sum(rate(vouch_interactions_written_total{${J}}[5m]))`, 'rows per second'],
        [`max(vouch_interactions_lag_seconds{${J}})`, 'lag (s)'],
      ],
    },
    {
      title: 'Outbox lag and dead letters (targets under 5 s and 0)',
      exprs: [
        [`max(vouch_outbox_lag_seconds{${J}})`, 'outbox lag (s)'],
        [`max by (queue) (vouch_dead_letter_jobs{${J}})`, 'dead letters {{queue}}'],
      ],
    },
  ]);
}

/**
 * @typedef {{ uid: string, title: string, expr: string, op: 'gt' | 'lt', threshold: number, for: string, severity: 'critical' | 'warning', summary: string, noData?: 'OK' | 'Alerting' | 'NoData' }} AlertSpec
 */

const P = `job="${PRODUCTION_JOB}"`;

/** @type {AlertSpec[]} */
export const ALERTS = [
  // Phase 24 (ADRs 0114, 0120; docs/runbooks/discovery-clusters.md).
  {
    uid: 'vouch-deck-stale-discards',
    title: 'Stale deck discards spiking',
    expr: `sum(rate(vouch_deck_stale_discards_total{${P}}[10m])) * 60`,
    op: 'gt',
    threshold: 30,
    for: '10m',
    severity: 'warning',
    summary:
      'More than 30 decks a minute are discarded because settings changed (docs/runbooks/discovery-clusters.md).',
  },
  {
    uid: 'vouch-deck-build-failures-after-switch',
    title: 'Deck builds failing after settings changes',
    expr: `sum(rate(vouch_deck_build_failures_total{${P},reason="settings_changed"}[10m])) * 60`,
    op: 'gt',
    threshold: 1,
    for: '10m',
    severity: 'warning',
    summary:
      'Deck builds after a cluster or filter change keep failing. Consider turning discovery.clusters.v1 off (docs/runbooks/discovery-clusters.md).',
  },
  {
    uid: 'vouch-api-down',
    title: 'API not scraped (down or unreachable)',
    expr: `max(up{${P}})`,
    op: 'lt',
    threshold: 1,
    for: '3m',
    severity: 'critical',
    summary: 'Grafana cannot scrape the production API for 3 minutes.',
    noData: 'Alerting',
  },
  {
    uid: 'vouch-error-rate',
    title: 'API 5xx above 2%',
    expr: `sum(rate(http_requests_errors_total{${P},${USER_ROUTES}}[5m])) / clamp_min(sum(rate(http_request_duration_seconds_count{${P},${USER_ROUTES}}[5m])), 1e-9)`,
    op: 'gt',
    threshold: 0.02,
    for: '5m',
    severity: 'critical',
    summary: 'More than 2% of API requests failed with 5xx for 5 minutes.',
  },
  {
    uid: 'vouch-outbox-lag',
    title: 'Outbox lag above 60 s',
    expr: `max(vouch_outbox_lag_seconds{${P}})`,
    op: 'gt',
    threshold: 60,
    for: '2m',
    severity: 'critical',
    summary: 'Events are not being published: the oldest is over 60 s old.',
  },
  {
    uid: 'vouch-dead-letters',
    title: 'Dead-letter queue not empty',
    expr: `sum(vouch_dead_letter_jobs{${P}})`,
    op: 'gt',
    threshold: 0,
    for: '5m',
    severity: 'warning',
    summary: 'A job failed every retry and waits in a dlq.* queue.',
  },
  {
    uid: 'vouch-queue-stuck',
    title: 'A job has waited over 5 minutes',
    expr: `max(vouch_queue_oldest_waiting_seconds{${P}})`,
    op: 'gt',
    threshold: 300,
    for: '5m',
    severity: 'warning',
    summary: 'A queue is not being worked (workers stalled or overloaded).',
  },
  {
    uid: 'vouch-redis-memory',
    title: 'Redis memory above 70%',
    expr: `max(vouch_redis_memory_ratio{${P}})`,
    op: 'gt',
    threshold: 0.7,
    for: '10m',
    severity: 'warning',
    summary: 'Redis (noeviction) is filling up: writes fail when it is full.',
  },
  {
    uid: 'vouch-backup-age',
    title: 'Backup older than 26 hours',
    expr: `max(vouch_backup_age_seconds{${P}})`,
    op: 'gt',
    threshold: 26 * 3600,
    for: '30m',
    severity: 'critical',
    summary: 'The nightly backup to R2 has not succeeded for over 26 hours.',
    noData: 'Alerting',
  },
  {
    uid: 'vouch-sheds',
    title: 'Overload sheds',
    expr: `sum(increase(vouch_shed_total{${P}}[5m]))`,
    op: 'gt',
    threshold: 0,
    for: '0s',
    severity: 'warning',
    summary: 'The API refused requests or sockets under overload (503).',
  },
  // Phase 18 (ADRs 0064 to 0071): Radar writes no request logs, so these are how we notice trouble.
  {
    uid: 'vouch-radar-nearby-p95',
    title: 'Radar nearby p95 above 800 ms',
    expr: `histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket{${P},route="/v1/radar/nearby"}[5m])))`,
    op: 'gt',
    threshold: 0.8,
    for: '10m',
    severity: 'warning',
    summary:
      'GET /v1/radar/nearby p95 has been over 800 ms for 10 minutes (docs/runbooks/radar.md).',
  },
  {
    uid: 'vouch-radar-5xx',
    title: 'Radar 5xx above 2%',
    expr: `sum(rate(http_requests_errors_total{${P},${RADAR_ROUTES}}[5m])) / clamp_min(sum(rate(http_request_duration_seconds_count{${P},${RADAR_ROUTES}}[5m])), 1e-9)`,
    op: 'gt',
    threshold: 0.02,
    for: '10m',
    severity: 'critical',
    summary:
      'More than 2% of Radar requests failed with 5xx for 10 minutes. Consider the kill switch (docs/runbooks/radar.md).',
  },
  {
    uid: 'vouch-radar-review-queue',
    title: 'Radar restriction review queue above 10',
    expr: `max(vouch_radar_restrictions_review_pending{${P}})`,
    op: 'gt',
    threshold: 10,
    for: '30m',
    severity: 'warning',
    summary:
      'Automatic Radar restrictions are waiting for a moderator (Admin: Restrictions to review).',
  },
  // Phase 30 (ADR 0140, owner fix 1): an approved face sign-up is activated only once its face
  // template is saved; a template that failed every retry waits for staff.
  {
    uid: 'vouch-face-template-failed',
    title: 'Face templates not saved after every retry',
    expr: `max(vouch_face_templates_failed{${P}})`,
    op: 'gt',
    threshold: 0,
    for: '5m',
    severity: 'critical',
    summary:
      'Approved face sign-ups are waiting because their face template could not be saved. Check the face provider, then Admin: Face templates not saved, Retry now (docs/runbooks/face-signup.md).',
  },
  {
    uid: 'vouch-face-template-pending',
    title: 'Face templates waiting above 20 for 30 minutes',
    expr: `max(vouch_face_templates_pending{${P}})`,
    op: 'gt',
    threshold: 20,
    for: '30m',
    severity: 'warning',
    summary:
      'Many approved face sign-ups are waiting for their face template (retries running). The face provider may be failing or throttled.',
  },
  // Phase 32 (ADR 0145): a held account must not wait unseen, and the face bill guard is visible.
  {
    uid: 'vouch-verification-review-waiting',
    title: 'Held account waiting for a moderator over 30 minutes',
    expr: `max(vouch_verification_review_oldest_seconds{${P}})`,
    op: 'gt',
    threshold: 1800,
    for: '0s',
    severity: 'warning',
    summary:
      'An account is held in Admin: Verification reviews (face sign-up, possible duplicate, age or student ID). Decide it (docs/runbooks/face-signup.md).',
  },
  {
    uid: 'vouch-face-cap',
    title: 'Face checks paused: FACE_DAILY_CAP reached',
    expr: `max(vouch_face_cap_reached{${P}})`,
    op: 'gt',
    threshold: 0,
    for: '0s',
    severity: 'warning',
    summary:
      'New live face checks are refused until tomorrow (FACE_DAILY_CAP). Check for abuse before raising the cap (docs/runbooks/face-signup.md).',
  },
  // Phase 21 (ADRs 0092, 0094): Search writes no request logs, so these are how we notice trouble.
  {
    uid: 'vouch-search-people-p95',
    title: 'Search p95 above 800 ms',
    expr: `histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket{${P},route="/v1/search/people"}[5m])))`,
    op: 'gt',
    threshold: 0.8,
    for: '10m',
    severity: 'warning',
    summary:
      'GET /v1/search/people p95 has been over 800 ms for 10 minutes (docs/runbooks/search.md).',
  },
  {
    uid: 'vouch-search-anomaly-queue',
    title: 'Search anomaly review queue above 10',
    expr: `max(vouch_search_anomaly_queue{${P}})`,
    op: 'gt',
    threshold: 10,
    for: '1h',
    severity: 'warning',
    summary:
      'Search abuse flags are waiting for a moderator (Admin: Search, patterns to review; docs/runbooks/search.md).',
  },
  // Phase 23 (ADRs 0110, 0111): a "felt unsafe" flag or an event report is a safety item.
  {
    uid: 'vouch-events-unsafe-flag-overdue',
    title: 'A "felt unsafe" flag has waited over 2 hours',
    expr: `max(vouch_events_unsafe_flags_overdue{${P}})`,
    op: 'gt',
    threshold: 0,
    for: '5m',
    severity: 'critical',
    summary:
      'A "felt unsafe" rating has not been reviewed for 2 hours (Admin: Events, "felt unsafe" flags; docs/runbooks/events.md).',
  },
  {
    uid: 'vouch-events-high-risk-overdue',
    title: 'High-risk events waiting over 24 hours',
    expr: `max(vouch_events_high_risk_overdue{${P}})`,
    op: 'gt',
    threshold: 0,
    for: '30m',
    severity: 'warning',
    summary:
      'A house, farmhouse or trip event has waited over 24 hours for approval (Admin: Events, approval queue; docs/runbooks/events.md).',
  },
  {
    uid: 'vouch-events-list-p95',
    title: 'Events list p95 above 800 ms',
    expr: `histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket{${P},route="/v1/events"}[5m])))`,
    op: 'gt',
    threshold: 0.8,
    for: '10m',
    severity: 'warning',
    summary: 'GET /v1/events p95 has been over 800 ms for 10 minutes (docs/runbooks/events.md).',
  },
  // Phase 22 (ADR 0102): a spike of reports where a game card was in the evidence.
  {
    uid: 'vouch-chat-game-reports',
    title: 'Chat game reports spiking',
    expr: `sum(increase(vouch_chat_game_reports_total{${P}}[1h]))`,
    op: 'gt',
    threshold: 5,
    for: '30m',
    severity: 'warning',
    summary:
      'Reports with a game card in the evidence are above 5 per hour; review the deck and the flagged prompts (docs/runbooks/chat-games.md).',
  },
  // Phase 19 (ADRs 0073, 0075): Gossip queues and the text-moderation provider.
  {
    uid: 'vouch-gossip-urgent',
    title: 'Gossip URGENT queue not empty for 15 minutes',
    expr: `max(vouch_gossip_urgent_queue{${P}})`,
    op: 'gt',
    threshold: 0,
    for: '15m',
    severity: 'critical',
    summary:
      'A Gossip post that threatens violence is waiting for staff (docs/runbooks/gossip.md, threat handling).',
  },
  {
    uid: 'vouch-privacy-public-hidden-photo',
    title: 'A hidden photo is still under the public prefix',
    expr: `max(vouch_profile_privacy_public_hidden_photos{${P}})`,
    op: 'gt',
    threshold: 0,
    for: '30m',
    severity: 'critical',
    summary:
      'A photo of a private profile has stayed under the public prefix after its move should have finished (docs/runbooks/profile-privacy.md, "my private photo leaked").',
  },
  {
    uid: 'vouch-privacy-move-dead-letters',
    title: 'Profile photo move job has dead letters',
    expr: `max(vouch_dead_letter_jobs{${P},queue=~".*photoVisibility.*|dlq.bulk"})`,
    op: 'gt',
    threshold: 0,
    for: '5m',
    severity: 'critical',
    summary:
      'A photo move failed every retry and waits in a dead-letter queue (docs/runbooks/profile-privacy.md, move-job failures).',
  },
  {
    uid: 'vouch-gossip-review-queue',
    title: 'Gossip review queue above 20 for 1 hour',
    expr: `max(vouch_gossip_review_queue{${P}})`,
    op: 'gt',
    threshold: 20,
    for: '1h',
    severity: 'warning',
    summary: 'More than 20 Gossip posts have waited for a moderator for an hour.',
  },
  {
    uid: 'vouch-gossip-moderation-errors',
    title: 'Gossip moderation provider errors above 5%',
    expr: `sum(rate(vouch_gossip_moderation_errors_total{${P}}[15m])) / clamp_min(sum(rate(vouch_gossip_moderation_total{${P}}[15m])) + sum(rate(vouch_gossip_moderation_errors_total{${P}}[15m])), 1e-9)`,
    op: 'gt',
    threshold: 0.05,
    for: '15m',
    severity: 'critical',
    summary:
      'More than 5% of text-moderation calls failed. Posts are being held, not published (docs/runbooks/gossip.md, OpenAI outage).',
  },
  // Phase 15A (ADR 0033): an intimate-image case past its 2-hour deadline, or not disabled.
  {
    uid: 'vouch-ncii-overdue',
    title: 'NCII case past its 2-hour deadline',
    expr: `max(vouch_ncii_cases_overdue{${P}})`,
    op: 'gt',
    threshold: 0,
    for: '0s',
    severity: 'critical',
    summary: 'An intimate-image or impersonation report is past its deadline without a review.',
  },
  {
    uid: 'vouch-ncii-disable-pending',
    title: 'NCII content not disabled',
    expr: `max(vouch_ncii_disable_pending{${P}})`,
    op: 'gt',
    threshold: 0,
    for: '10m',
    severity: 'critical',
    summary: 'The automatic disable of a reported intimate image has not happened (retrying).',
  },
  // Phase 15A (ADR 0037): a grievance or takedown request past its deadline.
  {
    uid: 'vouch-grievances-overdue',
    title: 'Grievance past its deadline',
    expr: `max(vouch_grievances_overdue{${P}})`,
    op: 'gt',
    threshold: 0,
    for: '0s',
    severity: 'critical',
    summary: 'A grievance or takedown request is past its deadline (2 h, 3 h, 36 h or 7 days).',
  },
  // Phase 15A: SMS_DAILY_CAP fails closed: phone sign-ups (Path 2) are paused until it resets.
  {
    uid: 'vouch-sms-cap',
    title: 'SMS daily cap reached',
    expr: `max(vouch_sms_cap_reached{${P}})`,
    op: 'gt',
    threshold: 0,
    for: '0s',
    severity: 'warning',
    summary: 'Phone codes are refused for today (SMS_DAILY_CAP). Raise it or wait for the reset.',
  },
  {
    uid: 'vouch-consistency',
    title: 'Consistency violations',
    expr: `sum(vouch_consistency_violations{${P}})`,
    op: 'gt',
    threshold: 0,
    for: '0s',
    severity: 'warning',
    summary: 'The nightly cross-module check found violations.',
  },
];

/**
 * Grafana's provisioning rule group (`PUT /api/v1/provisioning/folder/{folder}/rule-groups/{group}`).
 * @param {{ datasourceUid: string, folderUid: string, contactPoint: string, alerts?: AlertSpec[], group?: string }} options
 */
export function alertRuleGroup({
  datasourceUid,
  folderUid,
  contactPoint,
  alerts = ALERTS,
  group = 'vouch-production',
}) {
  return {
    title: group,
    folderUid,
    interval: 60,
    rules: alerts.map((alert) => ({
      uid: alert.uid,
      title: alert.title,
      ruleGroup: group,
      folderUID: folderUid,
      condition: 'C',
      for: alert.for,
      noDataState: alert.noData ?? 'OK',
      execErrState: 'Error',
      labels: { severity: alert.severity, service: 'vouch' },
      annotations: {
        summary: alert.summary,
        runbook_url: `https://github.com/Tejas-lab-source/vouch/blob/main/docs/OPERATIONS.md#${alert.uid}`,
      },
      notification_settings: { receiver: contactPoint },
      data: [
        {
          refId: 'A',
          datasourceUid,
          relativeTimeRange: { from: 600, to: 0 },
          model: { refId: 'A', expr: alert.expr, instant: true, range: false },
        },
        {
          refId: 'C',
          datasourceUid: '__expr__',
          model: {
            refId: 'C',
            type: 'threshold',
            expression: 'A',
            conditions: [{ evaluator: { type: alert.op, params: [alert.threshold] } }],
          },
        },
      ],
    })),
  };
}

/**
 * Phase 20 (ADRs 0080 to 0086): "Private / public profiles". The share of profiles in each mode,
 * mode switches, the photo move job (moves, failures, lag, photos still public that should be
 * private), signed-URL issuance and swipe/match rates by the target's mode. Labels are fixed
 * words only: no person, photo or field name appears in any metric.
 */
export function profilePrivacyDashboard() {
  return dashboard('vouch-profile-privacy', 'Vouch — Profile privacy', [
    {
      title: 'Profiles by visibility mode',
      exprs: [[`max by (mode) (vouch_profile_privacy_profiles{${J}})`, '{{mode}}']],
    },
    {
      title: 'Share of profiles that are private',
      exprs: [
        [
          `max(vouch_profile_privacy_profiles{${J},mode="private"}) / clamp_min(sum(max by (mode) (vouch_profile_privacy_profiles{${J}})), 1)`,
          'private share',
        ],
      ],
      unit: 'percentunit',
    },
    {
      title: 'Mode switches per hour (by the mode switched to)',
      exprs: [
        [`sum by (to) (increase(vouch_profile_privacy_mode_switches_total{${J}}[1h]))`, '{{to}}'],
      ],
    },
    {
      title: 'Photo moves and failures per second',
      exprs: [
        [`sum(rate(vouch_profile_privacy_moves_total{${J}}[5m]))`, 'moved'],
        [`sum(rate(vouch_profile_privacy_move_failures_total{${J}}[5m]))`, 'failed'],
      ],
      unit: 'ops',
    },
    {
      title: 'Move lag: photos waiting to move',
      exprs: [[`max(vouch_profile_privacy_pending_moves{${J}})`, 'pending']],
    },
    {
      title: 'Hidden photos still under the public prefix (must be 0)',
      exprs: [[`max(vouch_profile_privacy_public_hidden_photos{${J}})`, 'public hidden']],
    },
    {
      title: 'Presigned URLs issued per second',
      exprs: [[`sum(rate(vouch_profile_privacy_signed_urls_total{${J}}[5m]))`, 'signed URLs']],
      unit: 'ops',
    },
    {
      title: 'Cards served per second, by variant',
      exprs: [
        [
          `sum by (view, mode) (rate(vouch_profile_privacy_card_views_total{${J}}[5m]))`,
          '{{view}} ({{mode}})',
        ],
      ],
      unit: 'ops',
    },
    {
      title: 'Swipes per second by the mode of the person swiped on',
      exprs: [
        [
          `sum by (mode, direction) (rate(vouch_profile_privacy_swipes_total{${J}}[15m]))`,
          '{{mode}} {{direction}}',
        ],
      ],
      unit: 'ops',
    },
    {
      title: 'Like rate by target mode',
      exprs: [
        [
          `sum by (mode) (rate(vouch_profile_privacy_swipes_total{${J},direction="like"}[1h])) / clamp_min(sum by (mode) (rate(vouch_profile_privacy_swipes_total{${J}}[1h])), 1e-9)`,
          '{{mode}}',
        ],
      ],
      unit: 'percentunit',
    },
    {
      title: 'Matches per hour by mode of each person',
      exprs: [
        [`sum by (mode) (increase(vouch_profile_privacy_matches_total{${J}}[1h]))`, '{{mode}}'],
      ],
    },
  ]);
}

/**
 * Phase 22 (ADRs 0095 to 0102): "Chat games". Games started and how they ended, invites,
 * skips, open games, and reports filed where a game card was in the evidence. No person, prompt
 * or answer appears in any label.
 */
export function chatGamesDashboard() {
  return dashboard('vouch-chat-games', 'Vouch — Chat games', [
    {
      title: 'Games started per hour by game',
      exprs: [[`sum by (game) (increase(vouch_chat_games_started_total{${J}}[1h]))`, '{{game}}']],
    },
    {
      title: 'Games that ended per hour by reason',
      exprs: [[`sum by (reason) (increase(vouch_chat_games_ended_total{${J}}[1h]))`, '{{reason}}']],
    },
    {
      title: 'Games that ended early per hour by game (ended, closed, expired)',
      exprs: [
        [
          `sum by (game) (increase(vouch_chat_games_ended_total{${J},reason=~"ended|closed|expired"}[1h]))`,
          '{{game}}',
        ],
      ],
    },
    {
      title: 'Invite accept rate (started / invited)',
      exprs: [
        [
          `sum(increase(vouch_chat_games_started_total{${J}}[6h])) / clamp_min(sum(increase(vouch_chat_game_invites_total{${J}}[6h])), 1)`,
          'accept rate',
        ],
      ],
      unit: 'percentunit',
    },
    {
      title: 'Skips per hour (share of started games)',
      exprs: [
        [`sum(increase(vouch_chat_game_skips_total{${J}}[1h]))`, 'skips'],
        [
          `sum(increase(vouch_chat_game_skips_total{${J}}[1h])) / clamp_min(sum(increase(vouch_chat_games_started_total{${J}}[1h])), 1)`,
          'skips per game',
        ],
      ],
    },
    {
      title: 'Open games by status',
      exprs: [[`sum by (status) (vouch_chat_games_open{${J}})`, '{{status}}']],
    },
    {
      title: 'Reports with a game card in the evidence, per hour (alert above 5 per hour)',
      exprs: [[`sum(increase(vouch_chat_game_reports_total{${J}}[1h]))`, 'reports']],
      thresholds: [3, 5],
    },
  ]);
}

/** Every dashboard, by file name. */
/**
 * Phase 24 (ADRs 0113 to 0120): discovery clusters, the college filter and the new onboarding.
 * Funnel, switches, automatic changes, stale decks and build failures. Cluster switches are
 * counted by destination kind only (home or other); no person or cluster name is a label.
 */
export function discoveryClustersDashboard() {
  return dashboard('vouch-discovery-clusters', 'Vouch — Discovery clusters and onboarding', [
    {
      title: 'Onboarding funnel (profiles at each stage)',
      exprs: [[`max by (stage) (vouch_profile_funnel{${J}})`, '{{stage}}']],
    },
    {
      title: 'Activation rate (activated ÷ all profiles)',
      exprs: [
        [
          `max(vouch_profile_funnel{${J},stage="activated"}) / clamp_min(max(vouch_profile_funnel{${J},stage="pending"}) + max(vouch_profile_funnel{${J},stage="active"}) + max(vouch_profile_funnel{${J},stage="hidden"}), 1)`,
          'activated share',
        ],
      ],
      unit: 'percentunit',
    },
    {
      title: 'Cluster switches per hour',
      exprs: [
        [`sum by (to) (increase(vouch_discovery_cluster_switches_total{${J}}[1h]))`, '{{to}}'],
      ],
    },
    {
      title: 'College filter changes per hour',
      exprs: [
        [
          `sum by (value, auto) (increase(vouch_discovery_college_filter_changes_total{${J}}[1h]))`,
          '{{value}} (auto={{auto}})',
        ],
      ],
    },
    {
      title: 'Automatic setting changes per hour (autoChanged)',
      exprs: [
        [`sum by (field) (increase(vouch_discovery_auto_changed_total{${J}}[1h]))`, '{{field}}'],
      ],
    },
    {
      title: 'Stale decks discarded per minute',
      exprs: [
        [`sum by (stage) (rate(vouch_deck_stale_discards_total{${J}}[5m])) * 60`, '{{stage}}'],
      ],
    },
    {
      title: 'Deck build failures per minute, by reason',
      exprs: [
        [`sum by (reason) (rate(vouch_deck_build_failures_total{${J}}[5m])) * 60`, '{{reason}}'],
      ],
    },
    {
      title: 'Students moved by a college cluster change (D15), per hour',
      exprs: [[`sum(increase(vouch_discovery_college_cluster_syncs_total{${J}}[1h]))`, 'moved']],
    },
  ]);
}

export function allDashboards() {
  return new Map([
    ['overview.json', overviewDashboard()],
    ['radar.json', radarDashboard()],
    ['search.json', searchDashboard()],
    ['events.json', eventsDashboard()],
    ['chat-games.json', chatGamesDashboard()],
    ['gossip.json', gossipDashboard()],
    ['profile-privacy.json', profilePrivacyDashboard()],
    ['discovery-clusters.json', discoveryClustersDashboard()],
    ['recommendations-ingestion.json', recommendationsIngestionDashboard()],
    ['recommendations.json', recommendationsDashboard()],
    ...MODULES.map(
      (m) =>
        /** @type {[string, ReturnType<typeof dashboard>]} */ ([`${m}.json`, moduleDashboard(m)]),
    ),
  ]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = new URL('./dashboards/', import.meta.url);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- this folder
  await mkdir(dir, { recursive: true });
  for (const [name, model] of allDashboards()) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed names, this folder
    await writeFile(new URL(name, dir), `${JSON.stringify(model, null, 2)}\n`);
  }
  // The rule group with placeholders; sync.js fills in the real data source and contact point.
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed file here
  await writeFile(
    new URL('./alerts.json', import.meta.url),
    `${JSON.stringify(alertRuleGroup({ datasourceUid: '${PROMETHEUS_UID}', folderUid: 'vouch', contactPoint: '${CONTACT_POINT}' }), null, 2)}\n`,
  );
  process.stdout.write('wrote infra/grafana/dashboards/*.json and alerts.json\n');
}
