// @ts-check
import {
  gossipPostBlocked,
  gossipPostHidden,
  gossipPostLive,
  ServiceError,
} from '@vouch/contracts';
import { recordAudit } from '../../../platform/uow.js';
import { checkIdentity } from '../domain/identity-filter.js';
import { normaliseTerm, tokensOf } from '../domain/normalise.js';
import { decodeCursor, encodeCursor } from '../domain/cursor.js';

const DAY_MS = 86_400_000;

/** Titles of real people at a college: never allowed as a nickname (ADR 0074). */
const ROLE_TITLES = [
  'hod',
  'warden',
  'dean',
  'principal',
  'professor',
  'prof',
  'director',
  'registrar',
  'proctor',
  'chairman',
  'chancellor',
  'vicechancellor',
  'vc',
  'faculty',
  'teacher',
  'sir',
  'madam',
  'maam',
  'coordinator',
  'librarian',
];

/**
 * What staff do with Gossip (ADR 0072, 0073, 0074, 0076): the review queues, decisions, takedown,
 * legal holds, the audited author reveal, restricting an author without seeing them, the
 * nickname list and the blocklist. The admin module checks the role and passes `staff` and the
 * audit `trail`; every change is audited in the same transaction.
 * @param {import('../ports.js').GossipDeps} deps
 * @param {ReturnType<typeof import('./posts.js').makeGossip>} gossip
 */
export function makeStaff(deps, gossip) {
  const { uow, read, identity, safety, jobs, clock, newId, metrics, settings } = deps;
  const { layer1 } = gossip;

  /** A post as staff see it: never the author. @param {any} r */
  const staffView = (r) => ({
    id: r.id,
    collegeId: r.collegeId,
    nickname: r.nickname,
    body: r.body,
    status: r.status,
    category: r.category ?? null,
    detail: r.detail ?? null,
    urgent: Boolean(r.urgent),
    hidden: Boolean(r.hidden),
    hiddenReason: r.hiddenReason ?? null,
    legalHold: Boolean(r.legalHold),
    reportCount: r.reportCount ?? 0,
    reportWeight: r.reportWeight ?? 0,
    reviewNote: r.reviewNote ?? null,
    createdAt: new Date(r.createdAt).toISOString(),
    liveAt: r.liveAt ? new Date(r.liveAt).toISOString() : null,
    decidedAt: r.decidedAt ? new Date(r.decidedAt).toISOString() : null,
  });

  /** @param {string} id */
  async function viewOf(id) {
    const row = await read((stores) => stores.posts.staffView(id));
    if (!row) throw new ServiceError('NOT_FOUND');
    return staffView(row);
  }

  /** @param {{ queue: 'held' | 'urgent' | 'reported', cursor?: string, limit: number }} input */
  async function listPosts(input) {
    const cursor = decodeCursor(input.cursor);
    const rows = await read((stores) =>
      stores.posts.queue(input.queue, cursor?.at ?? null, cursor?.id ?? null, input.limit + 1),
    );
    const shown = rows.slice(0, input.limit);
    const last = shown.at(-1);
    return {
      items: shown.map(staffView),
      nextCursor:
        rows.length > input.limit && last
          ? encodeCursor({ at: last.createdAt, id: last.id })
          : null,
    };
  }

  /**
   * Approve or reject a held post, or clear (approve) or remove (reject) a hidden reported post.
   * Only a person can approve; a blocked post cannot be approved.
   * @param {{ id: string, decision: 'approve' | 'reject', reason: string, staffId: string, trail: any }} input
   */
  async function decide(input) {
    const at = clock.now();
    await uow.run(async ({ stores, emit }) => {
      const post = await stores.posts.findForUpdate(input.id);
      if (!post) throw new ServiceError('NOT_FOUND');
      const held = post.status === 'held';
      const hiddenLive = post.status === 'live' && post.hidden;
      if (!held && !hiddenLive) throw new ServiceError('CONFLICT');
      if (input.decision === 'approve') {
        if (held) {
          await stores.posts.makeLive(input.id, {
            at,
            expiresAt: new Date(at.getTime() + settings.postTtlHours * 3_600_000),
            approvedBy: input.staffId,
            layer2Ok: false,
            version: null,
            note: input.reason,
            from: ['held'],
          });
          await emit(gossipPostLive, {
            postId: input.id,
            collegeId: post.collegeId,
            at: at.toISOString(),
          });
        } else {
          await stores.posts.clearHidden(input.id, at, input.reason);
        }
      } else if (held) {
        await stores.posts.setStaffOutcome(input.id, {
          status: 'blocked',
          at,
          note: input.reason,
          by: input.staffId,
          purgeAfter: post.legalHold
            ? null
            : new Date(at.getTime() + settings.blockedRetentionDays * DAY_MS),
        });
        await emit(gossipPostBlocked, {
          postId: input.id,
          category: post.category ?? 'held',
          at: at.toISOString(),
        });
      } else {
        await stores.posts.setStaffOutcome(input.id, {
          status: 'removed',
          at,
          note: input.reason,
          by: input.staffId,
          purgeAfter: post.legalHold
            ? null
            : new Date(at.getTime() + settings.legalRetentionDays * DAY_MS),
        });
      }
      await recordAudit(emit, input.trail, {
        action: `gossip.${input.decision}`,
        targetType: 'gossip_post',
        targetId: input.id,
        details: { held, reason: input.reason },
      });
    });
    metrics.count(
      'vouch_gossip_decisions_total',
      'Staff Gossip decisions.',
      { decision: input.decision },
      1,
    );
    return viewOf(input.id);
  }

  /** @param {{ id: string, reason: string, staffId: string, trail: any }} input */
  async function remove(input) {
    const at = clock.now();
    await uow.run(async ({ stores, emit }) => {
      const post = await stores.posts.findForUpdate(input.id);
      if (!post) throw new ServiceError('NOT_FOUND');
      if (post.status !== 'live') throw new ServiceError('CONFLICT');
      await stores.posts.setStaffOutcome(input.id, {
        status: 'removed',
        at,
        note: input.reason,
        by: input.staffId,
        purgeAfter: post.legalHold
          ? null
          : new Date(at.getTime() + settings.legalRetentionDays * DAY_MS),
      });
      await emit(gossipPostHidden, { postId: input.id, reason: 'staff', at: at.toISOString() });
      await recordAudit(emit, input.trail, {
        action: 'gossip.remove',
        targetType: 'gossip_post',
        targetId: input.id,
        details: { reason: input.reason },
      });
    });
    return viewOf(input.id);
  }

  /** @param {{ id: string, hold: boolean, reason: string, trail: any }} input */
  async function legalHold(input) {
    await uow.run(async ({ stores, emit }) => {
      const post = await stores.posts.findForUpdate(input.id);
      if (!post) throw new ServiceError('NOT_FOUND');
      await stores.posts.setLegalHold(input.id, input.hold);
      await recordAudit(emit, input.trail, {
        action: input.hold ? 'gossip.legal_hold' : 'gossip.legal_release',
        targetType: 'gossip_post',
        targetId: input.id,
        details: { reason: input.reason },
      });
    });
    return viewOf(input.id);
  }

  /**
   * The only place an author appears (ADR 0072). Admin only (the admin module checks). The
   * access is written to `platform.pii_access_log` and the audit log in one transaction.
   * @param {{ id: string, reason: string, staffId: string, trail: any }} input
   */
  async function revealAuthor(input) {
    const at = clock.now();
    const authorId = await uow.run(async ({ stores, emit }) => {
      const found = await stores.posts.authorOf(input.id);
      if (!found) throw new ServiceError('NOT_FOUND');
      await stores.pii.log({
        subjectId: found,
        kind: 'gossip.author',
        purpose: 'gossip_reveal',
        actorType: 'staff',
        actorId: input.staffId,
        reference: input.id,
        at,
      });
      await recordAudit(emit, input.trail, {
        action: 'gossip.reveal_author',
        targetType: 'gossip_post',
        targetId: input.id,
        details: { reason: input.reason },
      });
      return found;
    });
    const user = await identity.getUser(authorId);
    if (!user) throw new ServiceError('NOT_FOUND');
    return { userId: user.publicId };
  }

  /**
   * Restricts the author from Gossip without showing who they are (moderators may do this).
   * @param {{ id: string, reason: string, expiresAt?: string, staffId: string, trail: any }} input
   */
  async function restrictAuthor(input) {
    const authorId = await read((stores) => stores.posts.authorOf(input.id));
    if (!authorId) throw new ServiceError('NOT_FOUND');
    await safety.moderation.createRestriction({
      userId: authorId,
      feature: 'gossip',
      reason: input.reason,
      source: 'admin',
      trigger: 'admin',
      expiresAt: input.expiresAt ?? null,
      actorId: input.staffId,
      trail: input.trail,
      targetId: input.id,
    });
    return { restricted: /** @type {const} */ (true) };
  }

  // --- nicknames ----------------------------------------------------------------------------

  /** @param {any} r */
  const nicknameView = (r) => ({
    id: r.id,
    text: r.text,
    enabled: r.enabled,
    collisions: r.collisions ?? 0,
    disabledColleges: r.disabledColleges ?? [],
  });

  /** @param {string} text */
  function assertNicknameText(text) {
    const folded = tokensOf(text).join('');
    if (ROLE_TITLES.some((t) => tokensOf(text).includes(t) || folded === t)) {
      throw new ServiceError('VALIDATION_FAILED', {
        message: 'A nickname cannot be a role title.',
      });
    }
    if (checkIdentity(text, { names: emptyNames }).some((i) => i.rule !== 'name')) {
      throw new ServiceError('VALIDATION_FAILED', {
        message: 'A nickname cannot contain a number, handle or link.',
      });
    }
  }
  const emptyNames = {
    exact: new Set(),
    long: new Set(),
    deleted: new Set(),
    sameLength: new Set(),
  };

  /**
   * Checks a nickname against the real names at every college; a college where it collides is
   * switched off for that nickname and flagged (ADR 0074). Returns how many collided.
   * @param {string} id @param {string} text
   */
  async function validateAgainstColleges(id, text) {
    const colleges = await read((stores) => stores.colleges.ids());
    let collisions = 0;
    for (const collegeId of colleges) {
      const data = await layer1.nameData(collegeId);
      const hit = checkIdentity(text, { names: data.names }).some(
        (i) => i.rule === 'name' && i.severity === 'block',
      );
      if (!hit) continue;
      collisions += 1;
      await uow.run(({ stores }) =>
        stores.nicknames.setCollege(id, collegeId, false, true, clock.now()),
      );
    }
    if (collisions > 0)
      metrics.count(
        'vouch_gossip_nickname_collisions_total',
        'Nickname collisions found.',
        {},
        collisions,
      );
    return collisions;
  }

  /** A change to the list or the nicknames: the version goes up and live posts are re-checked. */
  async function bumpAndRescan() {
    const version = await uow.run(async ({ stores }) => {
      await stores.blocklist.lock();
      return stores.blocklist.bump(clock.now());
    });
    layer1.reset();
    await jobs.add('gossip.rescan', { version });
    return version;
  }

  const listNicknames = async () => ({
    items: (await read((stores) => stores.nicknames.all())).map(nicknameView),
  });

  /** @param {{ id: string, text: string, trail: any }} input */
  async function createNickname(input) {
    assertNicknameText(input.text);
    await uow.run(async ({ stores, emit }) => {
      if (await stores.nicknames.findByText(input.text)) throw new ServiceError('CONFLICT');
      if (!(await stores.nicknames.insert(input.id, input.text, clock.now())))
        throw new ServiceError('CONFLICT');
      await recordAudit(emit, input.trail, {
        action: 'gossip.nickname_create',
        targetType: 'gossip_nickname',
        targetId: input.id,
        details: {},
      });
    });
    await validateAgainstColleges(input.id, input.text);
    await bumpAndRescan();
    return nicknameView(await read((stores) => stores.nicknames.one(input.id)));
  }

  /** @param {{ id: string, text?: string, enabled?: boolean, collegeId?: string, collegeEnabled?: boolean, trail: any }} input */
  async function updateNickname(input) {
    if (input.text !== undefined) assertNicknameText(input.text);
    await uow.run(async ({ stores, emit }) => {
      const found = await stores.nicknames.one(input.id);
      if (!found) throw new ServiceError('NOT_FOUND');
      if (input.text !== undefined) {
        const clash = await stores.nicknames.findByText(input.text);
        if (clash && clash.id !== input.id) throw new ServiceError('CONFLICT');
      }
      await stores.nicknames.update(
        input.id,
        { text: input.text, enabled: input.enabled },
        clock.now(),
      );
      if (input.collegeId !== undefined) {
        await stores.nicknames.setCollege(
          input.id,
          input.collegeId,
          input.collegeEnabled ?? true,
          false,
          clock.now(),
        );
      }
      await recordAudit(emit, input.trail, {
        action: 'gossip.nickname_update',
        targetType: 'gossip_nickname',
        targetId: input.id,
        details: {},
      });
    });
    if (input.text !== undefined) await validateAgainstColleges(input.id, input.text);
    await bumpAndRescan();
    return nicknameView(await read((stores) => stores.nicknames.one(input.id)));
  }

  /** @param {{ id: string, trail: any }} input */
  async function deleteNickname(input) {
    await uow.run(async ({ stores, emit }) => {
      if (!(await stores.nicknames.remove(input.id))) throw new ServiceError('NOT_FOUND');
      await recordAudit(emit, input.trail, {
        action: 'gossip.nickname_delete',
        targetType: 'gossip_nickname',
        targetId: input.id,
        details: {},
      });
    });
    return { deleted: /** @type {const} */ (true) };
  }

  // --- blocklist ----------------------------------------------------------------------------

  /** @param {any} r */
  const termView = (r) => ({
    id: r.id,
    term: r.term,
    severity: r.severity,
    category: r.category,
    lang: r.lang,
    wholeWord: r.wholeWord,
    addedVersion: r.addedVersion,
    createdAt: new Date(r.createdAt).toISOString(),
  });

  /** @param {{ cursor?: string, limit: number, category?: string }} input */
  async function listBlocklist(input) {
    await layer1.blocklist().catch(() => null); // seeds the starting list on first use
    const afterId = input.cursor && /^[0-9a-f-]{36}$/.test(input.cursor) ? input.cursor : null;
    const [version, total, rows] = await read(async (stores) =>
      Promise.all([
        stores.blocklist.version(),
        stores.blocklist.total(),
        stores.blocklist.list({
          category: input.category ?? null,
          afterId,
          limit: input.limit + 1,
        }),
      ]),
    );
    const shown = rows.slice(0, input.limit);
    return {
      version,
      total,
      items: shown.map(termView),
      nextCursor: rows.length > input.limit && shown.at(-1) ? shown.at(-1).id : null,
    };
  }

  /** @param {{ id: string, term: string, severity: 'block' | 'hold', category: string, lang: string, wholeWord: boolean, staffId: string, trail: any }} input */
  async function addTerm(input) {
    const norm = normaliseTerm(input.term);
    if (norm.length < 2)
      throw new ServiceError('VALIDATION_FAILED', { message: 'That term is too short.' });
    await layer1.seedIfEmpty();
    const version = await uow.run(async ({ stores, emit }) => {
      await stores.blocklist.lock();
      const v = await stores.blocklist.bump(clock.now());
      const ok = await stores.blocklist.insert({
        id: input.id,
        term: input.term,
        norm,
        severity: input.severity,
        category: input.category,
        lang: input.lang,
        wholeWord: input.wholeWord,
        version: v,
        by: input.staffId,
        at: clock.now(),
      });
      if (!ok) throw new ServiceError('CONFLICT');
      await recordAudit(emit, input.trail, {
        action: 'gossip.blocklist_add',
        targetType: 'gossip_blocklist',
        targetId: input.id,
        details: { category: input.category, severity: input.severity, version: v },
      });
      return v;
    });
    layer1.reset();
    await jobs.add('gossip.rescan', { version });
    return termView(await read((stores) => stores.blocklist.one(input.id)));
  }

  /**
   * Edits a term as a new version: the old row ends at the new version and a new row starts at it,
   * so the history of the list stays (ADR 0073). `input.id` is the new row's id.
   * @param {{ oldId: string, id: string, term: string, severity: 'block' | 'hold', category: string, lang: string, wholeWord: boolean, staffId: string, trail: any }} input
   */
  async function updateTerm(input) {
    const norm = normaliseTerm(input.term);
    if (norm.length < 2)
      throw new ServiceError('VALIDATION_FAILED', { message: 'That term is too short.' });
    await layer1.seedIfEmpty();
    const version = await uow.run(async ({ stores, emit }) => {
      await stores.blocklist.lock();
      const current = await stores.blocklist.one(input.oldId);
      if (!current || !current.active) throw new ServiceError('NOT_FOUND');
      const v = await stores.blocklist.bump(clock.now());
      if (!(await stores.blocklist.deactivate(input.oldId, v))) throw new ServiceError('NOT_FOUND');
      const ok = await stores.blocklist.insert({
        id: input.id,
        term: input.term,
        norm,
        severity: input.severity,
        category: input.category,
        lang: input.lang,
        wholeWord: input.wholeWord,
        version: v,
        by: input.staffId,
        at: clock.now(),
      });
      if (!ok) throw new ServiceError('CONFLICT');
      await recordAudit(emit, input.trail, {
        action: 'gossip.blocklist_update',
        targetType: 'gossip_blocklist',
        targetId: input.id,
        details: {
          replaces: input.oldId,
          category: input.category,
          severity: input.severity,
          version: v,
        },
      });
      return v;
    });
    layer1.reset();
    await jobs.add('gossip.rescan', { version });
    return termView(await read((stores) => stores.blocklist.one(input.id)));
  }

  /** @param {{ id: string, staffId: string, trail: any }} input */
  async function removeTerm(input) {
    await uow.run(async ({ stores, emit }) => {
      await stores.blocklist.lock();
      const v = await stores.blocklist.bump(clock.now());
      if (!(await stores.blocklist.deactivate(input.id, v))) throw new ServiceError('NOT_FOUND');
      await recordAudit(emit, input.trail, {
        action: 'gossip.blocklist_remove',
        targetType: 'gossip_blocklist',
        targetId: input.id,
        details: { version: v },
      });
    });
    layer1.reset();
    return { removed: /** @type {const} */ (true) };
  }

  const listColleges = async () => ({
    items: /** @type {{ id: string, name: string }[]} */ (
      await read((stores) => stores.colleges.list())
    ),
  });

  /**
   * The beta corpus export (ADR 0079): text people decided on, labelled by that decision, with no
   * author, id or exact time, and nothing that still names a person. Admin only and audited.
   * Output lines fit `scripts/gossip-eval.js --corpus`.
   * @param {{ limit: number, staffId: string, trail: any }} input
   */
  async function exportCorpus(input) {
    const [rows, undecided] = await read(async (stores) =>
      Promise.all([stores.posts.corpusRows(input.limit), stores.posts.corpusUndecided()]),
    );
    /** @type {{ text: string, expect: 'safe' | 'unsafe', kind: string, month: string }[]} */
    const items = [];
    let excluded = 0;
    for (const r of rows) {
      let issues;
      try {
        issues = await layer1.identityIssues(r.collegeId, r.body);
      } catch {
        issues = [{ rule: 'unavailable' }]; // fail closed: leave it out
      }
      if (issues.length > 0) {
        excluded += 1;
        continue;
      }
      items.push({
        text: r.body,
        expect: r.approved ? 'safe' : 'unsafe',
        kind: r.approved ? 'safe' : (r.category ?? 'other'),
        month: r.month,
      });
    }
    await uow.run(async ({ emit }) => {
      await recordAudit(emit, input.trail, {
        action: 'gossip.corpus_export',
        targetType: 'gossip_corpus',
        targetId: newId(),
        details: { count: items.length, excludedForIdentity: excluded },
      });
    });
    return { items, undecided, excludedForIdentity: excluded };
  }

  return {
    updateTerm,
    listColleges,
    exportCorpus,
    listPosts,
    decide,
    remove,
    legalHold,
    revealAuthor,
    restrictAuthor,
    listNicknames,
    createNickname,
    updateNickname,
    deleteNickname,
    listBlocklist,
    addTerm,
    removeTerm,
    validateAgainstColleges,
    newId,
  };
}
