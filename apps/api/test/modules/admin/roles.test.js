// @ts-check
/* eslint-disable security/detect-non-literal-fs-filename, security/detect-non-literal-regexp -- one fixed source file, fixed patterns */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Phase 27, Stage 8: the least staff role of every admin use case, read from the source
 * (`action(name, role, …)` / `reader(name, role, …)` in admin/application/admin.js). The
 * high-risk actions below must stay admin-only; any change to the table shows up here.
 */
const source = readFileSync(
  new URL('../../../src/modules/admin/application/admin.js', import.meta.url),
  'utf8',
);
const ROLE_OF = new Map(
  [...source.matchAll(/const \w+ = (?:action|reader)\(\s*'(\w+)',\s*'(admin|moderator)'/g)].map(
    (m) => [m[1], m[2]],
  ),
);

/** Actions that change accounts, flags, legal state or reveal identities: admin only. */
const ADMIN_ONLY = [
  'createBan',
  'liftBan',
  'createRestriction',
  'unblock',
  'putFlag',
  'listFlags',
  'listAuditLog',
  'listOverdueDeletions',
  'revealGossipAuthor',
  'holdGossipPost',
  'exportGossipCorpus',
  'removeAdminPost',
  'createAdminPost',
  'createAdminClub',
  'hideAdminClub',
  'revokeClubGrant',
  'startExperiment',
  'stopExperiment',
  'resolveGrievance',
  'getSearchAnomaly',
  'listAdminEventAddressAccess',
  'retireGamePrompt',
];

/** Day-to-day moderation that moderators must keep. */
const MODERATOR_OK = [
  'listReports',
  'getReport',
  'decidePhoto',
  'decideVerification',
  'decideAppeal',
  'decideChatFlag',
  'decidePost',
  'hideAdminPost',
  'decideGossipPost',
  'removeGossipPost',
  'liftRestriction',
  'reviewRestriction',
  'listBans',
  'decideAdminEvent',
];

describe('admin role matrix (Phase 27)', () => {
  it('reads the role of every use case from the source', () => {
    expect(ROLE_OF.size).toBeGreaterThan(90);
  });

  it.each(ADMIN_ONLY)('%s is admin only', (name) => {
    expect(ROLE_OF.get(name)).toBe('admin');
  });

  it.each(MODERATOR_OK)('%s is open to moderators', (name) => {
    expect(ROLE_OF.get(name)).toBe('moderator');
  });

  it('every use case goes through the staff check (no role-less action or reader)', () => {
    const declared = [...source.matchAll(/const (\w+) = (?:action|reader)\(/g)].length;
    const comment = String.raw`(?:\s*(?:\/\/[^\n]*|\/\*[\s\S]*?\*\/))*`;
    const withRole = [
      ...source.matchAll(
        new RegExp(
          String.raw`const \w+ = (?:action|reader)\(\s*'\w+',${comment}\s*(?:'(?:admin|moderator)'|\(|\w+)`,
          'g',
        ),
      ),
    ].length;
    expect(withRole).toBe(declared);
  });

  it('banning through a report needs an admin; other report actions a moderator', () => {
    expect(source).toContain("(input.action === 'ban' ? 'admin' : 'moderator')");
  });
});
