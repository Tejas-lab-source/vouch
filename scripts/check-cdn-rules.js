// @ts-check
/**
 * Checks that the CDN serves only the public photo prefix (Phase 20, ADR 0082). Every private
 * prefix must answer 403 through the CDN: `backups/`, `id-cards/` and `private-photos/`.
 * Read-only; run it before turning `profile.privacy.v1` on and after any CDN rule change.
 *
 *   node scripts/check-cdn-rules.js --cdn https://cdn.example.app
 */
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

export const PRIVATE_PREFIXES = ['backups/', 'id-cards/', 'private-photos/', 'uploads/'];

/**
 * @param {{ cdn: string, fetch?: typeof fetch }} options
 * @returns {Promise<{ prefix: string, status: number, ok: boolean }[]>}
 */
export async function checkCdnRules({ cdn, fetch: fetchImpl = fetch }) {
  const base = cdn.replace(/\/+$/, '');
  return Promise.all(
    PRIVATE_PREFIXES.map(async (prefix) => {
      const res = await fetchImpl(`${base}/${prefix}rule-check-${Date.now()}`, {
        redirect: 'manual',
      });
      return { prefix, status: res.status, ok: res.status === 403 };
    }),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { cdn: { type: 'string' } } });
  if (!values.cdn) {
    console.error('usage: node scripts/check-cdn-rules.js --cdn <url>');
    process.exit(2);
  }
  const results = await checkCdnRules({ cdn: values.cdn });
  for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.prefix} -> ${r.status}`);
  process.exit(results.every((r) => r.ok) ? 0 : 1);
}
