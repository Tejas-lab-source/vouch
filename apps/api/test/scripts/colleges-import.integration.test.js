// @ts-check
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { normaliseEmail } from '../../src/modules/identity/domain/email.js';
import { systemClock } from '../../src/platform/clock.js';
import { createIdGenerator } from '../../src/platform/ids.js';
import { importColleges } from '../../scripts/colleges-import.js';
import { HOOK_TIMEOUT_MS, startInfra } from '../platform/helpers.js';

const FILE = new URL('../../scripts/data/india-colleges.json', import.meta.url);

describe('the college list (scripts/data/india-colleges.json)', () => {
  /** @type {{ colleges: { name: string, city: string, cluster: string, domains: string[] }[], skipped: { name: string, domain: string, reason: string }[] }} */
  let data;
  beforeAll(async () => {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the bundled list
    data = JSON.parse(await readFile(FILE, 'utf8'));
  });

  it('has valid, exact, lower-case, unique domains and complete entries', () => {
    const all = data.colleges.flatMap((c) => c.domains);
    expect(all.length).toBeGreaterThan(200);
    expect(new Set(all).size).toBe(all.length);
    for (const c of data.colleges) {
      expect(c.name.length).toBeGreaterThan(0);
      expect(c.name.length).toBeLessThanOrEqual(200);
      expect(c.city.length).toBeGreaterThan(0);
      expect(c.cluster.length).toBeGreaterThan(0);
      for (const d of c.domains) {
        expect(d).toBe(d.toLowerCase());
        expect(d).not.toMatch(/[<>*\s]/);
        expect(normaliseEmail(`student@${d}`)?.domain).toBe(d);
      }
    }
  });

  it('every held-back row says why; one that shares an imported domain says so', () => {
    const imported = new Set(data.colleges.flatMap((c) => c.domains));
    for (const s of data.skipped) {
      expect(s.reason.length).toBeGreaterThan(10);
      if (imported.has(s.domain)) expect(s.reason).toMatch(/already imported/);
    }
  });
});

describe('colleges-import (real Postgres)', () => {
  /** @type {import('../platform/helpers.js').Infra} */
  let infra;
  beforeAll(async () => {
    infra = await startInfra();
  }, HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await infra?.stop();
  }, HOOK_TIMEOUT_MS);

  const newId = createIdGenerator({ clock: systemClock });
  const LIST = [
    { name: 'Alpha College', city: 'Pune', cluster: 'Pune', domains: ['alpha.example.edu'] },
    { name: 'Beta College', city: 'Delhi', cluster: 'Delhi NCR', domains: ['beta.example.edu'] },
    { name: 'Gamma College', city: 'Noida', cluster: 'Delhi NCR', domains: ['Gamma.Example.edu'] },
  ];

  it('a dry run changes nothing', async () => {
    const result = await importColleges({ sql: infra.admin, newId, colleges: LIST, dryRun: true });
    expect(result).toMatchObject({ existing: [], failed: [] });
    expect(result.added).toHaveLength(3);
    const rows = await infra.admin`SELECT 1 FROM platform.colleges WHERE name LIKE '%College'`;
    expect(rows).toHaveLength(0);
  });

  it('adds every college, shares one cluster, and a second run adds nothing', async () => {
    const first = await importColleges({ sql: infra.admin, newId, colleges: LIST });
    expect(first).toMatchObject({ existing: [], failed: [] });
    expect(first.added).toHaveLength(3);
    const rows = await infra.admin`SELECT c.name, c.email_domains, k.name AS cluster
      FROM platform.colleges c JOIN platform.campus_clusters k ON k.id = c.cluster_id
      WHERE c.name LIKE '%College' ORDER BY c.name`;
    expect(rows.map((r) => r.cluster)).toEqual(['Pune', 'Delhi NCR', 'Delhi NCR']);
    expect(rows[2]?.email_domains).toEqual(['gamma.example.edu']);
    const second = await importColleges({ sql: infra.admin, newId, colleges: LIST });
    expect(second.added).toEqual([]);
    expect(second.existing).toHaveLength(3);
  });

  it('reports a bad entry and still adds the others', async () => {
    const result = await importColleges({
      sql: infra.admin,
      newId,
      colleges: [
        { name: 'Bad Domain College', city: 'Pune', domains: ['not a domain'] },
        { name: 'Delta College', city: 'Pune', domains: ['delta.example.edu'] },
      ],
    });
    expect(result.added).toEqual(['Delta College']);
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0]?.name).toBe('Bad Domain College');
  });

  it('imports the whole shipped list, and all of it is there afterwards', async () => {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the bundled list
    const data = JSON.parse(await readFile(FILE, 'utf8'));
    const result = await importColleges({ sql: infra.admin, newId, colleges: data.colleges });
    expect(result.failed).toEqual([]);
    expect(result.added.length + result.existing.length).toBe(data.colleges.length);
    const [{ n }] = await infra.admin`SELECT count(*)::int AS n FROM platform.colleges
      WHERE email_domains && ${data.colleges.flatMap((/** @type {any} */ c) => c.domains)}::text[]`;
    expect(n).toBe(data.colleges.length);
  }, 120_000);
});
