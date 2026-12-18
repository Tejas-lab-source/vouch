// @ts-check
/**
 * Uploads the dashboards and alert rules to Grafana Cloud (Phase 15; checklist B10).
 *
 *   GRAFANA_URL=https://<stack>.grafana.net GRAFANA_TOKEN=<service account token> \
 *   GRAFANA_PROMETHEUS_UID=<data source uid> GRAFANA_CONTACT_POINT=<contact point name> \
 *     node infra/grafana/sync.js [--test-alert | --clear-test-alert]
 *
 * Before uploading anything it checks that the contact point exists in Grafana and has a real
 * recipient (email addresses or a Telegram bot token and chat id); otherwise it stops with a
 * message naming the problem (setup: docs/runbooks/alerts-setup.md).
 *
 * The token is read from the environment only, never from a flag or a file. `--test-alert`
 * adds an always-firing rule so you can confirm notifications reach you; `--clear-test-alert`
 * removes it.
 */
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { alertRuleGroup, allDashboards } from './build.js';

export const FOLDER = { uid: 'vouch', title: 'Vouch' };

const SETUP_DOC = 'docs/runbooks/alerts-setup.md';

/**
 * Whether a contact point name is still a placeholder (from the docs or the generated JSON).
 * @param {string} name
 */
export const isPlaceholderContactPoint = (name) =>
  /^\s*$|[$<>{}]|changeme|change-me|example|todo|placeholder/i.test(name);

/**
 * Why a contact point cannot deliver alerts, or null when it looks real. Grafana's default
 * email contact point ships with `<example@email.com>`; Telegram needs a bot token and chat id.
 * Secret settings come back redacted (`[REDACTED]`) or under `secureFields`, which counts as set.
 * @param {any} point
 */
export function contactPointProblem(point) {
  const settings = point?.settings ?? {};
  const secure = point?.secureFields ?? {};
  const settingMap = new Map(Object.entries(settings));
  const secureMap = new Map(Object.entries(secure));
  const has = (/** @type {string} */ key) => {
    const value = settingMap.get(key);
    return Boolean(secureMap.get(key)) || (typeof value === 'string' && value.trim() !== '');
  };
  if (point?.type === 'email') {
    const addresses = String(settings.addresses ?? '')
      .split(/[;,\n]/)
      .map((a) => a.trim())
      .filter(Boolean);
    if (addresses.length === 0) return 'the email contact point has no addresses';
    if (addresses.some((a) => /example\.(com|org)|^<.*>$/i.test(a))) {
      return `the email contact point still has a placeholder address (${addresses.join(', ')})`;
    }
    return null;
  }
  if (point?.type === 'telegram') {
    if (!has('bottoken')) return 'the Telegram contact point has no bot token';
    if (!has('chatid')) return 'the Telegram contact point has no chat id';
    return null;
  }
  return null;
}

/**
 * @param {{ url: string, token: string, datasourceUid: string, contactPoint: string, fetch?: typeof fetch, log?: (line: string) => void }} options
 */
export function createGrafanaSync({
  url,
  token,
  datasourceUid,
  contactPoint,
  fetch: fetchImpl = fetch,
  log = () => {},
}) {
  const base = url.replace(/\/+$/, '');
  /** @param {string} method @param {string} path @param {unknown} [body] @param {boolean} [allow404] */
  const call = async (method, path, body, allow404 = false) => {
    const response = await fetchImpl(`${base}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        // Keep provisioned rules editable in the UI (they are re-synced from git anyway).
        'x-disable-provenance': 'true',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (allow404 && response.status === 404) return null;
    const text = await response.text();
    if (!response.ok)
      throw new Error(`Grafana ${method} ${path}: ${response.status} ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  };

  const ensureFolder = async () => {
    if (!(await call('GET', `/api/folders/${FOLDER.uid}`, undefined, true))) {
      await call('POST', '/api/folders', FOLDER);
      log(`created folder ${FOLDER.title}`);
    }
  };

  /**
   * Fails clearly unless the contact point named in GRAFANA_CONTACT_POINT exists in Grafana and
   * can deliver (alert rules pointing at a missing or placeholder receiver are silently useless).
   */
  const checkContactPoint = async () => {
    const fix = `Create it in Grafana (Alerting → Contact points) as described in ${SETUP_DOC}, then set GRAFANA_CONTACT_POINT to its exact name.`;
    if (isPlaceholderContactPoint(contactPoint)) {
      throw new Error(`GRAFANA_CONTACT_POINT "${contactPoint}" is a placeholder. ${fix}`);
    }
    /** @type {any[]} */
    const points = (await call('GET', '/api/v1/provisioning/contact-points')) ?? [];
    const mine = points.filter((p) => p?.name === contactPoint);
    if (mine.length === 0) {
      const names = [...new Set(points.map((p) => p?.name).filter(Boolean))];
      throw new Error(
        `contact point "${contactPoint}" does not exist in Grafana (found: ${names.join(', ') || 'none'}). ${fix}`,
      );
    }
    const problems = mine.map(contactPointProblem).filter(Boolean);
    if (problems.length === mine.length) {
      throw new Error(
        `contact point "${contactPoint}" cannot deliver alerts: ${problems.join('; ')}. ${fix}`,
      );
    }
    log(`contact point ${contactPoint}: ${mine.map((p) => p.type).join(', ')}`);
  };

  return {
    checkContactPoint,
    async syncAll() {
      await checkContactPoint();
      await ensureFolder();
      for (const [name, model] of allDashboards()) {
        // Panels refer to the data source through the $datasource variable.
        await call('POST', '/api/dashboards/db', {
          dashboard: { ...model, id: null },
          folderUid: FOLDER.uid,
          overwrite: true,
          message: 'infra/grafana (git)',
        });
        log(`dashboard ${name}`);
      }
      const group = alertRuleGroup({ datasourceUid, folderUid: FOLDER.uid, contactPoint });
      await call(
        'PUT',
        `/api/v1/provisioning/folder/${FOLDER.uid}/rule-groups/${group.title}`,
        group,
      );
      log(`alert rules: ${group.rules.length}`);
    },
    async testAlert() {
      await checkContactPoint();
      await ensureFolder();
      const group = alertRuleGroup({
        datasourceUid,
        folderUid: FOLDER.uid,
        contactPoint,
        group: 'vouch-test',
        alerts: [
          {
            uid: 'vouch-test-alert',
            title: 'Test alert (remove with --clear-test-alert)',
            expr: 'vector(1)',
            op: 'gt',
            threshold: 0,
            for: '0s',
            severity: 'warning',
            summary: 'A test alert from infra/grafana/sync.js. If you received this, alerts work.',
          },
        ],
      });
      await call('PUT', `/api/v1/provisioning/folder/${FOLDER.uid}/rule-groups/vouch-test`, group);
      log('test alert added: it fires within about 2 minutes');
    },
    async clearTestAlert() {
      await call('DELETE', '/api/v1/provisioning/alert-rules/vouch-test-alert', undefined, true);
      log('test alert removed');
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: { 'test-alert': { type: 'boolean' }, 'clear-test-alert': { type: 'boolean' } },
  });
  const env = new Map(Object.entries(process.env));
  const missing = [
    'GRAFANA_URL',
    'GRAFANA_TOKEN',
    'GRAFANA_PROMETHEUS_UID',
    'GRAFANA_CONTACT_POINT',
  ].filter((name) => !env.get(name));
  if (missing.length > 0) {
    process.stderr.write(`missing: ${missing.join(', ')}\n`);
    process.exitCode = 1;
  } else {
    const sync = createGrafanaSync({
      url: String(env.get('GRAFANA_URL')),
      token: String(env.get('GRAFANA_TOKEN')),
      datasourceUid: String(env.get('GRAFANA_PROMETHEUS_UID')),
      contactPoint: String(env.get('GRAFANA_CONTACT_POINT')),
      log: (line) => process.stdout.write(`${line}\n`),
    });
    const task = values['test-alert']
      ? sync.testAlert()
      : values['clear-test-alert']
        ? sync.clearTestAlert()
        : sync.syncAll();
    await task.catch((error) => {
      process.stderr.write(
        `grafana sync failed: ${error instanceof Error ? error.message : error}\n`,
      );
      process.exitCode = 1;
    });
  }
}
