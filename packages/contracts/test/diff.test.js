// @ts-check
/* eslint-disable security/detect-object-injection -- walks trusted, build-time snapshots by
   endpoint id in tests; no user input. */
import { describe, expect, it } from 'vitest';
import {
  applyDiffExceptions,
  buildSchemaSnapshot,
  DIFF_EXCEPTIONS,
  diffSnapshots,
} from '../tooling/index.js';

/** @returns {any} */
const snapshot = () => structuredClone(buildSchemaSnapshot());

/**
 * Applies a change to a fresh snapshot and returns the breaking changes it causes.
 * @param {(next: any) => void} change
 */
function breakingAfter(change) {
  const before = snapshot();
  const after = snapshot();
  change(after);
  return diffSnapshots(before, after);
}

describe('contract diff', () => {
  it('reports nothing for identical snapshots', () => {
    expect(diffSnapshots(snapshot(), snapshot())).toEqual([]);
  });

  describe('additive changes pass', () => {
    it.each([
      [
        'a new optional request field',
        (/** @type {any} */ s) => {
          s.http.swipe.request.body.properties.source = { type: 'string' };
        },
      ],
      [
        'a new response field',
        (/** @type {any} */ s) => {
          s.http.swipe.response.properties.superLike = { type: 'boolean' };
          s.http.swipe.response.required.push('superLike');
        },
      ],
      [
        'a new endpoint',
        (/** @type {any} */ s) => {
          s.http.listLikesIn = structuredClone(s.http.getDeck);
        },
      ],
      [
        'a new event version beside the old one',
        (/** @type {any} */ s) => {
          s.events['match.created.v2'] = structuredClone(s.events['match.created.v1']);
        },
      ],
      [
        'a new enum value in a response',
        (/** @type {any} */ s) => {
          s.socket.serverToClient['conversation.closed'].payload.properties.reason.enum.push(
            'expired',
          );
        },
      ],
      [
        'a relaxed request limit',
        (/** @type {any} */ s) => {
          s.http.reportUser.request.body.properties.note.maxLength = 1000;
        },
      ],
      [
        'a new error code',
        (/** @type {any} */ s) => {
          s.errors.TOO_MANY_PHOTOS = 409;
        },
      ],
    ])('%s', (_label, change) => {
      expect(breakingAfter(change)).toEqual([]);
    });
  });

  describe('breaking changes fail', () => {
    it.each([
      [
        'a removed response field',
        'http.swipe.response.matchId',
        (/** @type {any} */ s) => {
          delete s.http.swipe.response.properties.matchId;
        },
      ],
      [
        'a narrowed type',
        'http.swipe.response.matched',
        (/** @type {any} */ s) => {
          s.http.swipe.response.properties.matched.type = 'string';
        },
      ],
      [
        'a renamed event',
        'events.match.created.v1',
        (/** @type {any} */ s) => {
          s.events['match.made.v1'] = s.events['match.created.v1'];
          delete s.events['match.created.v1'];
        },
      ],
      [
        'a new required request field',
        'http.blockUser.request.body.reason',
        (/** @type {any} */ s) => {
          s.http.blockUser.request.body.properties.reason = { type: 'string' };
          s.http.blockUser.request.body.required.push('reason');
        },
      ],
      [
        'a removed enum value',
        'http.swipe.request.body.direction',
        (/** @type {any} */ s) => {
          s.http.swipe.request.body.properties.direction.enum = ['like'];
        },
      ],
      [
        'a tightened request limit',
        'http.reportUser.request.body.note',
        (/** @type {any} */ s) => {
          s.http.reportUser.request.body.properties.note.maxLength = 100;
        },
      ],
      [
        'a response field made optional',
        'http.swipe.response.matchId',
        (/** @type {any} */ s) => {
          s.http.swipe.response.required = ['matched'];
        },
      ],
      [
        'a removed endpoint',
        'http.getDeck',
        (/** @type {any} */ s) => {
          delete s.http.getDeck;
        },
      ],
      [
        'a changed path',
        'http.getDeck.path',
        (/** @type {any} */ s) => {
          s.http.getDeck.path = '/v1/cards';
        },
      ],
      [
        'tightened auth',
        'http.getConfig.auth',
        (/** @type {any} */ s) => {
          s.http.getConfig.auth = 'user';
        },
      ],
      [
        'a removed socket event',
        'socket.clientToServer.sync',
        (/** @type {any} */ s) => {
          delete s.socket.clientToServer.sync;
        },
      ],
      [
        'a removed error code',
        'errors.BLOCKED',
        (/** @type {any} */ s) => {
          delete s.errors.BLOCKED;
        },
      ],
      [
        'a removed union option in an ack',
        'socket.clientToServer.message.send.ack',
        (/** @type {any} */ s) => {
          s.socket.clientToServer['message.send'].ack.oneOf.pop();
        },
      ],
      [
        'a removed job payload field',
        'jobs.media.processImage.payload.userId',
        (/** @type {any} */ s) => {
          delete s.jobs['media.processImage'].payload.properties.userId;
        },
      ],
    ])('%s', (_label, expectedPath, change) => {
      const breaking = breakingAfter(change);
      expect(breaking.length).toBeGreaterThan(0);
      expect(breaking.map((b) => b.path).join('\n')).toContain(expectedPath);
    });
  });
});

describe('reviewed diff exceptions (Phase 26, one time)', () => {
  /** The five Phase 26 entries, kept here as a fixture after their removal from main. */
  const PHASE_26 = Object.freeze(
    [
      'http.getEvent.response.host',
      'http.createEvent.response.host',
      'http.updateEvent.response.host',
      'http.adminListClubRequests.response.items[].clubLink',
      'http.adminDecideClubRequest.response.clubLink',
    ].map((path) => ({
      path,
      message: 'union replaced by a single schema',
      reason: 'fixture: docs/audits/PHASE_26_AUDIT.md',
    })),
  );
  /**
   * `before` with a top-level response field made nullable, as PR #48 left it on main.
   * @param {any} s @param {string} id @param {string} field
   */
  const nullableOn = (s, id, field) => {
    const props = new Map(Object.entries(s.http[id].response.properties));
    s.http[id].response.properties = Object.fromEntries(
      props.set(field, { anyOf: [props.get(field), { type: 'null' }] }),
    );
  };
  /** The snapshot main had after PR #48: the five fields nullable. */
  const mainAfterPr48 = () => {
    const s = snapshot();
    for (const id of ['getEvent', 'createEvent', 'updateEvent']) nullableOn(s, id, 'host');
    nullableOn(s, 'adminDecideClubRequest', 'clubLink');
    const items = s.http.adminListClubRequests.response.properties.items;
    items.items.properties.clubLink = {
      anyOf: [items.items.properties.clubLink, { type: 'null' }],
    };
    return s;
  };

  it('the reviewed list is empty again once the Phase 26 change is on main', () => {
    expect(DIFF_EXCEPTIONS).toEqual([]);
    expect(Object.isFrozen(DIFF_EXCEPTIONS)).toBe(true);
    const s = snapshot();
    expect(applyDiffExceptions(diffSnapshots(s, s), s, s).unused).toEqual([]);
  });

  it('excuses exactly the five narrowings from the main left by PR #48, and nothing else', () => {
    const before = mainAfterPr48();
    const after = snapshot();
    const { failing, excused, unused } = applyDiffExceptions(
      diffSnapshots(before, after),
      before,
      after,
      PHASE_26,
    );
    expect(failing).toEqual([]);
    expect(excused).toHaveLength(5);
    expect(unused).toEqual([]);
  });

  it('still fails the same narrowing on any other path', () => {
    const before = snapshot();
    nullableOn(before, 'getEventV2', 'host');
    before.http.getEventV2.response.properties.host =
      before.http.getEventV2.response.properties.host.anyOf[0];
    nullableOn(before, 'getClub', 'name');
    const after = snapshot();
    const { failing, excused } = applyDiffExceptions(
      diffSnapshots(before, after),
      before,
      after,
      PHASE_26,
    );
    expect(excused).toEqual([]);
    expect(failing.map((c) => c.path)).toContain('http.getClub.response.name');
  });

  it('still fails when anything inside an excepted field also changed (a removed host field)', () => {
    const after = snapshot();
    delete after.http.getEvent.response.properties.host.properties.badge;
    const before = mainAfterPr48();
    const { failing } = applyDiffExceptions(diffSnapshots(before, after), before, after, PHASE_26);
    expect(failing.map((c) => c.path)).toContain('http.getEvent.response.host');
  });

  it('still fails a widening anywhere, including on an excepted path', () => {
    const after = snapshot();
    nullableOn(after, 'getEvent', 'host');
    const before = snapshot();
    const { failing } = applyDiffExceptions(diffSnapshots(before, after), before, after, PHASE_26);
    expect(failing.length).toBeGreaterThan(0);
    expect(failing.map((c) => c.path).join('\n')).toContain('http.getEvent.response.host');
  });

  it('reports entries nothing matched, so they get removed once on main', () => {
    const s = snapshot();
    const { failing, unused } = applyDiffExceptions(diffSnapshots(s, s), s, s, PHASE_26);
    expect(failing).toEqual([]);
    expect(unused).toHaveLength(5);
  });
});
