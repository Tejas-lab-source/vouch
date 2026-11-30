// @ts-check
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPiiCrypto, logPiiAccess } from '../../src/platform/pii-crypto.js';
import { asRole, DB_HOOK_TIMEOUT_MS, MODULE_ROLES, startDatabase } from '../db/helpers.js';

const KEY = randomBytes(32).toString('base64');
const OLD = randomBytes(32).toString('base64');

describe('PII field encryption (ADR 0030)', () => {
  it('round-trips, with a fresh IV each time, and binds the value to its AAD', () => {
    const pii = createPiiCrypto({ keyId: 'k2', key: KEY });
    const a = pii.seal('asha@example.com', 'identity.email:u1');
    const b = pii.seal('asha@example.com', 'identity.email:u1');
    expect(a.equals(b)).toBe(false);
    expect(a.toString('utf8')).not.toContain('asha');
    expect(pii.open(a, 'identity.email:u1').toString()).toBe('asha@example.com');
    expect(() => pii.open(a, 'identity.email:u2')).toThrow();
    expect(pii.keyIdOf(a)).toBe('k2');
  });

  it('a tampered ciphertext does not decrypt', () => {
    const pii = createPiiCrypto({ keyId: 'k1', key: KEY });
    const sealed = pii.seal(Buffer.from('photo bytes'), 'media.reference:u1');
    const last = sealed.length - 1;
    sealed.writeUInt8((sealed.readUInt8(last) ^ 0xff) & 0xff, last);
    expect(() => pii.open(sealed, 'media.reference:u1')).toThrow();
  });

  it('rotation: retired keys still decrypt, new values use the active key', () => {
    const before = createPiiCrypto({ keyId: 'k1', key: OLD });
    const sealed = before.seal('9876543210', 'identity.phone:u1');
    const after = createPiiCrypto({ keyId: 'k2', key: KEY, retired: [`k1:${OLD}`] });
    expect(after.open(sealed, 'identity.phone:u1').toString()).toBe('9876543210');
    expect(after.keyIdOf(after.seal('x', 'y'))).toBe('k2');
    const without = createPiiCrypto({ keyId: 'k2', key: KEY });
    expect(() => without.open(sealed, 'identity.phone:u1')).toThrow(/no PII key k1/);
  });

  it('refuses a key of the wrong size', () => {
    expect(() =>
      createPiiCrypto({ keyId: 'k1', key: randomBytes(16).toString('base64') }),
    ).toThrow();
  });
});

describe('platform.pii_access_log (append-only)', () => {
  /** @type {Awaited<ReturnType<typeof startDatabase>>} */
  let db;
  beforeAll(async () => {
    db = await startDatabase();
  }, DB_HOOK_TIMEOUT_MS);
  afterAll(async () => {
    await db?.stop();
  }, DB_HOOK_TIMEOUT_MS);

  const subjectId = '01936f3e-8a4b-7c2d-9e1f-0a1b2c3d4e5f';

  it('modules record decryptions; nobody can edit or delete a recent row', async () => {
    // The identity role can add a row (rolled back by asRole)...
    await asRole(db.sql, MODULE_ROLES.identity, (tx) =>
      logPiiAccess(tx, {
        subjectId,
        kind: 'email',
        purpose: 'login_alert',
        actorType: 'system',
        at: new Date(),
      }),
    );
    // ...and a committed row cannot be changed afterwards.
    await db.sql.begin((tx) =>
      logPiiAccess(tx, {
        subjectId,
        kind: 'email',
        purpose: 'login_alert',
        actorType: 'system',
        at: new Date(),
      }),
    );
    const [row] =
      await db.sql`SELECT * FROM platform.pii_access_log WHERE subject_id = ${subjectId}`;
    expect(row).toMatchObject({ data_kind: 'email', purpose: 'login_alert', actor_type: 'system' });
    await expect(db.sql`UPDATE platform.pii_access_log SET purpose = 'appeal'`).rejects.toThrow();
    await expect(db.sql`DELETE FROM platform.pii_access_log`).rejects.toThrow();
    // Identity can only add rows: it cannot read the log.
    await expect(
      asRole(db.sql, MODULE_ROLES.identity, (tx) => tx`SELECT * FROM platform.pii_access_log`),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('refuses a purpose outside the list, before touching the database', async () => {
    await expect(
      logPiiAccess(/** @type {any} */ (null), {
        subjectId,
        kind: 'email',
        purpose: /** @type {any} */ ('marketing'),
        actorType: 'system',
        at: new Date(),
      }),
    ).rejects.toThrow(/refused PII purpose/);
  });
});
