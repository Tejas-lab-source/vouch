// @ts-check
import { z } from 'zod';
import * as s from './samples.js';

/** @typedef {Record<string, { valid: unknown[], invalid: unknown[] }>} Fixtures */

/** @param {string} name @param {number} version @param {unknown} payload */
const envelope = (name, version, payload) => ({
  id: 42,
  name,
  version,
  occurredAt: s.TS,
  traceId: 'trace-1',
  payload,
});

/** Socket fixtures, keyed `socket.<event>.payload` / `socket.<event>.ack`. @type {Fixtures} */
export const socketFixtures = {
  'socket.auth.revoked.payload': {
    valid: [{ reason: 'signed_in_elsewhere' }, { reason: 'banned' }],
    invalid: [{ reason: 'rotated' }, {}],
  },
  'socket.message.send.payload': {
    valid: [{ conversationId: s.ID, clientMsgId: s.UUID4, kind: 'text', body: 'hello' }],
    invalid: [
      { conversationId: s.ID, clientMsgId: s.UUID4, kind: 'text', body: '' },
      { conversationId: s.ID, clientMsgId: s.UUID4, kind: 'text', body: 'x'.repeat(1001) },
      { conversationId: s.ID, clientMsgId: s.UUID4, kind: 'image', body: 'x' },
    ],
  },
  'socket.message.send.ack': {
    valid: [
      { ok: true, clientMsgId: s.UUID4, seq: 8, createdAt: s.TS },
      { ok: false, error: { code: 'CONVERSATION_CLOSED', message: 'Closed', requestId: 'req-2' } },
    ],
    invalid: [{ ok: true, id: s.ID, seq: 8, createdAt: s.TS }, { ok: false }],
  },
  'socket.message.read.payload': {
    valid: [{ conversationId: s.ID, seq: 3 }],
    invalid: [{ conversationId: s.ID, seq: 0 }],
  },
  'socket.message.delivered.payload': {
    valid: [{ conversationId: s.ID, seq: 3 }],
    invalid: [{ seq: 3 }],
  },
  'socket.sync.payload': {
    valid: [{ cursors: [{ conversationId: s.ID, lastSeq: 0 }] }, { cursors: [] }],
    invalid: [{ cursors: [{ conversationId: s.ID, lastSeq: -1 }] }],
  },
  'socket.sync.ack': {
    valid: [{ ok: true, messages: [s.message], truncated: false }],
    invalid: [{ ok: true, messages: [s.message] }],
  },
  'socket.auth.refresh.payload': { valid: [{ token: 'eyJhbGciOi' }], invalid: [{ token: '' }] },
  'socket.auth.refresh.ack': {
    valid: [
      { ok: true, expiresAt: s.TS },
      {
        ok: false,
        error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.', requestId: 'r1' },
      },
    ],
    invalid: [{ ok: true }],
  },
  'socket.auth.expired.payload': {
    valid: [{ reason: 'token_expired' }],
    invalid: [{ reason: 'other' }],
  },
  'socket.message.new.payload': { valid: [s.message], invalid: [{ ...s.message, seq: 0 }] },
  'socket.match.new.payload': {
    valid: [{ matchId: s.ID, conversationId: null, user: s.card }],
    invalid: [{ matchId: s.ID, user: s.card }],
  },
  'socket.conversation.closed.payload': {
    valid: [{ conversationId: s.ID, reason: 'unmatched' }],
    invalid: [{ conversationId: s.ID, reason: 'expired' }],
  },
  'socket.config.changed.payload': { valid: [{}], invalid: [{ flags: {} }] },
  'socket.receipt.updated.payload': {
    valid: [{ conversationId: s.ID, deliveredSeq: 9, readSeq: 4 }],
    invalid: [
      { conversationId: s.ID, deliveredSeq: 9 },
      { conversationId: s.ID, deliveredSeq: 1, readSeq: 1, body: 'x' },
    ],
  },
};

/** Domain event envelopes, keyed `event.<name>`. @type {Fixtures} */
export const eventFixtures = {
  'event.user.created.v1': {
    valid: [
      envelope('user.created.v1', 1, {
        userId: s.ID,
        publicId: s.PUBLIC_ID,
        collegeId: s.ID,
        clusterId: s.ID2,
        birthDate: '2004-02-29',
        status: 'active',
        createdAt: s.TS,
      }),
    ],
    invalid: [envelope('user.created.v1', 2, { userId: s.ID })],
  },
  'event.user.signed_in.v1': {
    valid: [
      envelope('user.signed_in.v1', 1, {
        userId: s.ID,
        deviceId: s.ID2,
        platform: 'web',
        appVersion: null,
        newDevice: true,
        revokedSessions: 1,
        signedInAt: s.TS,
      }),
    ],
    invalid: [
      envelope('user.signed_in.v1', 1, {
        userId: s.ID,
        deviceId: s.ID2,
        platform: 'web',
        appVersion: null,
        newDevice: true,
        revokedSessions: 1,
        signedInAt: s.TS,
        email: 'a@example.com',
      }),
    ],
  },
  'event.user.graduation_changed.v1': {
    valid: [
      envelope('user.graduation_changed.v1', 1, {
        userId: s.ID,
        status: 'lapsed',
        gradYear: 2027,
        changedAt: s.TS,
      }),
    ],
    invalid: [
      envelope('user.graduation_changed.v1', 1, {
        userId: s.ID,
        status: 'graduated',
        gradYear: 2027,
        changedAt: s.TS,
      }),
    ],
  },
  'event.user.deleted.v1': {
    valid: [envelope('user.deleted.v1', 1, { userId: s.ID, deletedAt: s.TS, eraseBy: s.TS })],
    invalid: [envelope('user.deleted.v2', 1, { userId: s.ID, deletedAt: s.TS, eraseBy: s.TS })],
  },
  'event.profile.updated.v1': {
    valid: [
      envelope('profile.updated.v1', 1, {
        userId: s.ID,
        status: 'active',
        changed: ['bio'],
        updatedAt: s.TS,
      }),
    ],
    invalid: [
      envelope('profile.updated.v1', 1, {
        userId: s.ID,
        status: 'active',
        changed: [],
        updatedAt: s.TS,
      }),
    ],
  },
  'event.profile.privacy_changed.v1': {
    valid: [
      envelope('profile.privacy_changed.v1', 1, {
        userId: s.ID,
        mode: 'private',
        previousMode: 'public',
        change: ['mode', 'cover'],
        changedAt: s.TS,
      }),
      envelope('profile.privacy_changed.v1', 1, {
        userId: s.ID,
        mode: 'private',
        previousMode: null,
        change: ['cover_missing'],
        changedAt: s.TS,
      }),
    ],
    invalid: [
      envelope('profile.privacy_changed.v1', 1, {
        userId: s.ID,
        mode: 'private',
        previousMode: null,
        change: [],
        changedAt: s.TS,
      }),
      envelope('profile.privacy_changed.v1', 1, {
        userId: s.ID,
        mode: 'hidden',
        previousMode: null,
        change: ['mode'],
        changedAt: s.TS,
      }),
    ],
  },
  'event.discovery.settings_changed.v1': {
    valid: [
      envelope('discovery.settings_changed.v1', 1, {
        userId: s.ID,
        version: 2,
        changed: ['discoveryCluster', 'collegeFilter'],
        changedAt: s.TS,
      }),
    ],
    invalid: [
      envelope('discovery.settings_changed.v1', 1, {
        userId: s.ID,
        version: 2,
        changed: [],
        changedAt: s.TS,
      }),
      envelope('discovery.settings_changed.v1', 1, {
        userId: s.ID,
        version: 2,
        changed: ['discoveryCluster'],
        clusterId: s.ID2,
        changedAt: s.TS,
      }),
    ],
  },
  'event.profile.onboarded.v1': {
    valid: [envelope('profile.onboarded.v1', 1, { userId: s.ID, completedAt: s.TS })],
    invalid: [envelope('profile.onboarded.v1', 1, { userId: s.ID })],
  },
  'event.profile.text_flagged.v1': {
    valid: [
      envelope('profile.text_flagged.v1', 1, {
        userId: s.ID,
        field: 'bio',
        ruleId: 'threat',
        ruleVersion: 1,
        severity: 'priority',
        text: 'some text',
        flaggedAt: s.TS,
      }),
    ],
    invalid: [
      envelope('profile.text_flagged.v1', 1, {
        userId: s.ID,
        field: 'name',
        ruleId: 'threat',
        ruleVersion: 1,
        severity: 'priority',
        text: 'x',
        flaggedAt: s.TS,
      }),
    ],
  },
  'event.photo.uploaded.v1': {
    valid: [
      envelope('photo.uploaded.v1', 1, {
        uploadId: s.ID,
        userId: s.ID2,
        rawKey: 'uploads/raw/x',
        contentType: 'image/png',
        confirmedAt: s.TS,
      }),
    ],
    invalid: [
      envelope('photo.uploaded.v1', 1, {
        uploadId: s.ID,
        userId: s.ID2,
        rawKey: 'uploads/raw/x',
        contentType: 'image/gif',
        confirmedAt: s.TS,
      }),
    ],
  },
  'event.photo.approved.v1': {
    valid: [
      envelope('photo.approved.v1', 1, {
        photoId: s.ID,
        uploadId: s.ID2,
        userId: s.ID,
        keys: { w400: 'a', w1080: 'b' },
        approvedAt: s.TS,
      }),
      envelope('photo.approved.v1', 1, {
        photoId: s.ID,
        uploadId: s.ID2,
        userId: s.ID,
        keys: { w400: 'a', w1080: 'b' },
        approvedAt: s.TS,
        purpose: 'post_image',
        meta: { width: 1080, height: 720, color: '#aabbcc' },
      }),
    ],
    invalid: [
      envelope('photo.approved.v1', 1, {
        photoId: s.ID,
        uploadId: s.ID2,
        userId: s.ID,
        keys: { w400: 'a', w1080: 'b' },
        approvedAt: s.TS,
        meta: { width: 0, height: 720, color: 'red' },
      }),
      envelope('photo.approved.v1', 1, {
        photoId: s.ID,
        uploadId: s.ID2,
        userId: s.ID,
        keys: { w400: 'a' },
        approvedAt: s.TS,
      }),
    ],
  },
  'event.photo.rejected.v1': {
    valid: [
      envelope('photo.rejected.v1', 1, {
        photoId: null,
        uploadId: s.ID,
        userId: s.ID2,
        reason: 'not_an_image',
        rejectedAt: s.TS,
      }),
    ],
    invalid: [
      envelope('photo.rejected.v1', 1, {
        photoId: null,
        uploadId: s.ID,
        userId: s.ID2,
        reason: 'ugly',
        rejectedAt: s.TS,
      }),
    ],
  },
  'event.deck.served.v1': {
    valid: [
      envelope('deck.served.v1', 1, { viewerId: s.ID, targetIds: [s.ID2], servedAt: s.TS }),
      envelope('deck.served.v1', 1, {
        viewerId: s.ID,
        targetIds: [s.ID2],
        servedAt: s.TS,
        deckBuildId: s.ID,
        positions: [0],
        slots: [1],
      }),
    ],
    invalid: [
      envelope('deck.served.v1', 1, { viewerId: s.ID, targetIds: [], servedAt: s.TS }),
      envelope('deck.served.v1', 1, {
        viewerId: s.ID,
        targetIds: [s.ID2],
        servedAt: s.TS,
        slots: [2],
      }),
      envelope('deck.served.v1', 1, {
        viewerId: s.ID,
        targetIds: [s.ID2],
        servedAt: s.TS,
        positions: [-1],
      }),
    ],
  },
  'event.discovery.signals.v1': {
    valid: [
      envelope('discovery.signals.v1', 1, {
        viewerId: s.ID,
        signals: [
          { targetId: s.ID2, kind: 'profile_open' },
          { targetId: s.ID2, kind: 'photos_viewed_3plus', dwell: 3 },
        ],
        at: s.TS,
      }),
    ],
    invalid: [
      envelope('discovery.signals.v1', 1, { viewerId: s.ID, signals: [], at: s.TS }),
      envelope('discovery.signals.v1', 1, {
        viewerId: s.ID,
        signals: [{ targetId: s.ID2, kind: 'profile_open', dwell: 4 }],
        at: s.TS,
      }),
    ],
  },
  'event.swipe.recorded.v1': {
    valid: [
      envelope('swipe.recorded.v1', 1, {
        swiperId: s.ID,
        targetId: s.ID2,
        direction: 'like',
        swipedAt: s.TS,
      }),
      envelope('swipe.recorded.v1', 1, {
        swiperId: s.ID,
        targetId: s.ID2,
        direction: 'like',
        swipedAt: s.TS,
        source: 'radar',
      }),
    ],
    invalid: [
      envelope('swipe.recorded.v1', 1, {
        swiperId: s.ID,
        targetId: s.ID2,
        direction: 'superlike',
        swipedAt: s.TS,
      }),
    ],
  },
  'event.radar.like_received.v1': {
    valid: [
      envelope('radar.like_received.v1', 1, { likerId: s.ID, targetId: s.ID2, likedAt: s.TS }),
    ],
    invalid: [
      envelope('radar.like_received.v1', 1, {
        likerId: s.ID,
        targetId: s.ID2,
        likedAt: s.TS,
        cell: 'tdr1y3b',
      }),
      envelope('radar.like_received.v1', 1, { likerId: s.ID, likedAt: s.TS }),
    ],
  },
  'event.conversation.milestone.v1': {
    valid: [
      envelope('conversation.milestone.v1', 1, {
        conversationId: s.ID,
        userA: s.ID,
        userB: s.ID2,
        milestone: 'both_replied',
        at: s.TS,
      }),
    ],
    invalid: [
      envelope('conversation.milestone.v1', 1, {
        conversationId: s.ID,
        userA: s.ID,
        userB: s.ID2,
        milestone: 'hundred',
        at: s.TS,
      }),
    ],
  },
  'event.match.created.v1': {
    valid: [
      envelope('match.created.v1', 1, {
        matchId: s.ID,
        userLow: s.ID,
        userHigh: s.ID2,
        firstLikerId: s.ID2,
        createdAt: s.TS,
      }),
      envelope('match.created.v1', 1, {
        matchId: s.ID,
        userLow: s.ID,
        userHigh: s.ID2,
        firstLikerId: s.ID2,
        createdAt: s.TS,
        source: 'radar',
      }),
    ],
    invalid: [
      envelope('match.created.v1', 1, {
        matchId: s.ID,
        userLow: s.ID,
        userHigh: s.ID2,
        createdAt: s.TS,
      }),
    ],
  },
  'event.audit.recorded.v1': {
    valid: [
      envelope('audit.recorded.v1', 1, {
        auditId: s.ID,
        actorId: s.ID2,
        action: 'report.ban',
        targetType: 'report',
        targetId: s.ID,
        details: {},
        requestId: null,
        occurredAt: s.TS,
      }),
    ],
    invalid: [
      envelope('audit.recorded.v1', 1, {
        auditId: s.ID,
        actorId: s.ID2,
        action: 'Report Ban',
        targetType: 'report',
        targetId: s.ID,
        details: {},
        requestId: null,
        occurredAt: s.TS,
      }),
    ],
  },
  'event.match.unmatched.v1': {
    valid: [
      envelope('match.unmatched.v1', 1, {
        matchId: s.ID,
        userLow: s.ID,
        userHigh: s.ID2,
        unmatchedBy: null,
        unmatchedAt: s.TS,
      }),
    ],
    invalid: [{ ...envelope('match.unmatched.v1', 1, {}), occurredAt: 'yesterday' }],
  },
  'event.message.created.v1': {
    valid: [
      envelope('message.created.v1', 1, {
        conversationId: s.ID,
        seq: 1,
        senderId: s.ID,
        recipientId: s.ID2,
        kind: 'text',
        createdAt: s.TS,
      }),
    ],
    invalid: [
      envelope('message.created.v1', 1, {
        conversationId: s.ID,
        seq: 1,
        senderId: s.ID,
        recipientId: s.ID2,
        kind: 'text',
        body: 'secret',
        createdAt: s.TS,
      }),
    ],
  },
  'event.user.blocked.v1': {
    valid: [envelope('user.blocked.v1', 1, { blockerId: s.ID, blockedId: s.ID2, blockedAt: s.TS })],
    invalid: [
      envelope('user.blocked.v1', 1, { blockerId: s.PUBLIC_ID, blockedId: s.ID2, blockedAt: s.TS }),
    ],
  },
  'event.report.created.v1': {
    valid: [
      envelope('report.created.v1', 1, {
        reportId: s.ID,
        reporterId: s.ID,
        targetId: s.ID2,
        context: 'profile',
        reason: 'spam',
        createdAt: s.TS,
      }),
    ],
    invalid: [
      envelope('report.created.v1', 1, {
        reportId: s.ID,
        reporterId: s.ID,
        targetId: s.ID2,
        context: 'feed',
        reason: 'spam',
        createdAt: s.TS,
      }),
    ],
  },
  'event.user.banned.v1': {
    valid: [
      envelope('user.banned.v1', 1, {
        userId: s.ID,
        banId: s.ID2,
        expiresAt: null,
        bannedAt: s.TS,
      }),
    ],
    invalid: [
      {
        ...envelope('user.banned.v1', 1, {
          userId: s.ID,
          banId: s.ID2,
          expiresAt: null,
          bannedAt: s.TS,
        }),
        id: 0,
      },
    ],
  },
  'event.user.unbanned.v1': {
    valid: [envelope('user.unbanned.v1', 1, { userId: s.ID, banId: s.ID2, liftedAt: s.TS })],
    invalid: [envelope('user.unbanned.v1', 1, { userId: s.ID, banId: s.ID2 })],
  },
  'event.verification.decided.v1': {
    valid: [
      envelope('verification.decided.v1', 1, {
        userId: s.ID,
        reviewId: s.ID2,
        decision: 'approved',
        decidedAt: s.TS,
      }),
    ],
    invalid: [
      envelope('verification.decided.v1', 1, {
        userId: s.ID,
        reviewId: s.ID2,
        decision: 'maybe',
        decidedAt: s.TS,
      }),
    ],
  },
  'event.verification.face_passed.v1': {
    valid: [
      envelope('verification.face_passed.v1', 1, {
        userId: s.ID,
        faceCheckId: s.ID2,
        decidedAt: s.TS,
      }),
    ],
    invalid: [envelope('verification.face_passed.v1', 1, { userId: s.ID, decidedAt: s.TS })],
  },
  'event.verification.student_confirmed.v1': {
    valid: [
      envelope('verification.student_confirmed.v1', 1, {
        userId: s.ID,
        reviewId: s.ID2,
        collegeId: s.ID,
        collegeCorrected: false,
        decidedAt: s.TS,
      }),
    ],
    invalid: [
      envelope('verification.student_confirmed.v1', 1, {
        userId: s.ID,
        reviewId: s.ID2,
        collegeId: s.ID,
        decidedAt: s.TS,
      }),
    ],
  },
};

// Phase 15B: club events, added to the event fixtures below.
Object.assign(eventFixtures, {
  'event.club.handover_decided.v1': {
    valid: [
      envelope('club.handover_decided.v1', 1, {
        handoverId: s.ID,
        fromUserId: s.ID2,
        toUserId: s.ID,
        clubName: 'Robotics',
        decision: 'approved',
        decidedAt: s.TS,
      }),
    ],
    invalid: [
      envelope('club.handover_decided.v1', 1, {
        handoverId: s.ID,
        fromUserId: s.PUBLIC_ID,
        toUserId: s.ID,
        clubName: 'Robotics',
        decision: 'maybe',
        decidedAt: s.TS,
      }),
    ],
  },
  'event.club.post_notified.v1': {
    valid: [
      envelope('club.post_notified.v1', 1, {
        postId: s.ID,
        clubName: 'Robotics',
        userIds: [s.ID2],
      }),
    ],
    invalid: [
      envelope('club.post_notified.v1', 1, { postId: s.ID, clubName: 'Robotics', userIds: [] }),
    ],
  },
  'event.club.access_decided.v1': {
    valid: [
      envelope('club.access_decided.v1', 1, {
        requestId: s.ID,
        userId: s.ID2,
        clubName: 'Debate Society',
        decision: 'approved',
        reason: 'Checked the club page.',
        decidedAt: s.TS,
      }),
    ],
    invalid: [
      envelope('club.access_decided.v1', 1, {
        requestId: s.ID,
        userId: s.PUBLIC_ID,
        clubName: 'Debate Society',
        decision: 'approved',
        reason: 'x',
        decidedAt: s.TS,
      }),
    ],
  },
  'event.club.grant_expiring.v1': {
    valid: [
      envelope('club.grant_expiring.v1', 1, {
        grantId: s.ID,
        userId: s.ID2,
        clubName: 'Debate Society',
        expiresAt: s.TS,
      }),
    ],
    invalid: [
      envelope('club.grant_expiring.v1', 1, { grantId: s.ID, userId: s.ID2, expiresAt: s.TS }),
    ],
  },
  'event.club.grant_ended.v1': {
    valid: [
      envelope('club.grant_ended.v1', 1, {
        grantId: s.ID,
        userId: s.ID2,
        clubId: s.ID,
        reason: 'graduation',
        endedAt: s.TS,
      }),
    ],
    invalid: [
      envelope('club.grant_ended.v1', 1, {
        grantId: s.ID,
        userId: s.ID2,
        clubId: s.ID,
        reason: 'bored',
        endedAt: s.TS,
      }),
    ],
  },
  'event.club.post_moderated.v1': {
    valid: [
      envelope('club.post_moderated.v1', 1, {
        postId: s.ID,
        clubId: s.ID2,
        posterUserId: s.ID,
        clubName: 'Debate Society',
        outcome: 'removed',
        reason: 'Not a club event.',
        at: s.TS,
      }),
    ],
    invalid: [
      envelope('club.post_moderated.v1', 1, {
        postId: s.ID,
        clubId: s.ID2,
        posterUserId: s.ID,
        clubName: 'Debate Society',
        outcome: 'deleted',
        reason: 'x',
        at: s.TS,
      }),
    ],
  },
});

/** Job payloads, keyed `job.<name>`. @type {Fixtures} */
export const jobFixtures = {
  'event.report.content_disabled.v1': {
    valid: [
      envelope('report.content_disabled.v1', 1, {
        reportId: s.ID,
        conversationId: s.ID2,
        seqs: [3, 4],
        disabled: true,
        at: s.TS,
      }),
    ],
    invalid: [
      envelope('report.content_disabled.v1', 1, {
        reportId: s.ID,
        conversationId: s.ID2,
        seqs: [],
        disabled: true,
        at: s.TS,
      }),
    ],
  },
  'event.user.warned.v1': {
    valid: [envelope('user.warned.v1', 1, { userId: s.ID, warningId: s.ID2, createdAt: s.TS })],
    invalid: [envelope('user.warned.v1', 1, { userId: s.ID, createdAt: s.TS })],
  },
  'event.verification.requested.v1': {
    valid: [
      envelope('verification.requested.v1', 1, {
        userId: s.ID,
        requestId: s.ID2,
        status: 'open',
        dueAt: s.TS,
        at: s.TS,
      }),
    ],
    invalid: [
      envelope('verification.requested.v1', 1, {
        userId: s.ID,
        requestId: s.ID2,
        status: 'waiting',
        dueAt: s.TS,
        at: s.TS,
      }),
    ],
  },
  'event.appeal.decided.v1': {
    valid: [
      envelope('appeal.decided.v1', 1, {
        appealId: s.ID,
        userId: s.ID2,
        banId: s.ID,
        decision: 'overturned',
        decidedAt: s.TS,
      }),
    ],
    invalid: [
      envelope('appeal.decided.v1', 1, {
        appealId: s.ID,
        userId: s.ID2,
        banId: s.ID,
        decision: 'pending',
        decidedAt: s.TS,
      }),
    ],
  },
  'event.report.sla_alert.v1': {
    valid: [
      envelope('report.sla_alert.v1', 1, {
        reportId: s.ID,
        priority: 'ncii',
        category: 'intimate_image',
        hoursOpen: 1,
        dueAt: s.TS,
        contentDisabled: true,
      }),
    ],
    invalid: [
      envelope('report.sla_alert.v1', 1, {
        reportId: s.ID,
        priority: 'ncii',
        category: 'intimate_image',
        hoursOpen: -1,
        dueAt: s.TS,
        contentDisabled: true,
      }),
    ],
  },
  'event.message.flagged.v1': {
    valid: [
      envelope('message.flagged.v1', 1, {
        conversationId: s.ID,
        seq: 6,
        senderId: s.ID,
        recipientId: s.ID2,
        ruleId: 'money_request',
        ruleVersion: 1,
        severity: 'review',
        context: [{ seq: 6, senderId: s.ID, body: 'send money', createdAt: s.TS }],
        flaggedAt: s.TS,
      }),
    ],
    invalid: [
      envelope('message.flagged.v1', 1, {
        conversationId: s.ID,
        seq: 6,
        senderId: s.ID,
        recipientId: s.ID2,
        ruleId: 'Money Request',
        ruleVersion: 1,
        severity: 'review',
        context: [{ seq: 6, senderId: s.ID, body: 'send money', createdAt: s.TS }],
        flaggedAt: s.TS,
      }),
    ],
  },
  'event.user.biometric_withdrawn.v1': {
    valid: [
      envelope('user.biometric_withdrawn.v1', 1, {
        userId: s.ID,
        reverify: true,
        withdrawnAt: s.TS,
      }),
    ],
    invalid: [envelope('user.biometric_withdrawn.v1', 1, { userId: s.ID, withdrawnAt: s.TS })],
  },
  'event.user.radar_consent_withdrawn.v1': {
    valid: [envelope('user.radar_consent_withdrawn.v1', 1, { userId: s.ID, withdrawnAt: s.TS })],
    invalid: [envelope('user.radar_consent_withdrawn.v1', 1, { userId: s.ID })],
  },
  'event.user.gossip_consent_withdrawn.v1': {
    valid: [envelope('user.gossip_consent_withdrawn.v1', 1, { userId: s.ID, withdrawnAt: s.TS })],
    invalid: [envelope('user.gossip_consent_withdrawn.v1', 1, { userId: s.ID })],
  },
  'event.gossip.post_live.v1': {
    valid: [envelope('gossip.post_live.v1', 1, { postId: s.ID, collegeId: s.ID2, at: s.TS })],
    invalid: [
      envelope('gossip.post_live.v1', 1, {
        postId: s.ID,
        collegeId: s.ID2,
        at: s.TS,
        authorId: s.ID,
      }),
    ],
  },
  'event.gossip.post_held.v1': {
    valid: [envelope('gossip.post_held.v1', 1, { postId: s.ID, category: 'held', at: s.TS })],
    invalid: [envelope('gossip.post_held.v1', 1, { postId: s.ID, at: s.TS })],
  },
  'event.gossip.post_blocked.v1': {
    valid: [envelope('gossip.post_blocked.v1', 1, { postId: s.ID, category: 'hate', at: s.TS })],
    invalid: [
      envelope('gossip.post_blocked.v1', 1, {
        postId: s.ID,
        category: 'hate',
        userId: s.ID,
        at: s.TS,
      }),
    ],
  },
  'event.gossip.threat_blocked.v1': {
    valid: [envelope('gossip.threat_blocked.v1', 1, { postId: s.ID, at: s.TS })],
    invalid: [envelope('gossip.threat_blocked.v1', 1, { at: s.TS })],
  },
  'event.gossip.post_hidden.v1': {
    valid: [envelope('gossip.post_hidden.v1', 1, { postId: s.ID, reason: 'reports', at: s.TS })],
    invalid: [envelope('gossip.post_hidden.v1', 1, { postId: s.ID, reason: 'because', at: s.TS })],
  },
  'event.search.discoverability_changed.v1': {
    valid: [
      envelope('search.discoverability_changed.v1', 1, {
        userId: s.ID,
        discoverability: 'my_college',
        changedAt: s.TS,
      }),
    ],
    invalid: [
      envelope('search.discoverability_changed.v1', 1, {
        userId: s.ID,
        discoverability: 'everyone',
        changedAt: s.TS,
      }),
      envelope('search.discoverability_changed.v1', 1, {
        userId: s.ID,
        discoverability: 'nobody',
        changedAt: s.TS,
        query: 'x',
      }),
    ],
  },
  'event.search.anomaly.v1': {
    valid: [
      envelope('search.anomaly.v1', 1, {
        userId: s.ID,
        kind: 'same_target',
        count: 5,
        windowHours: 24,
        recentAnomalies: 2,
        at: s.TS,
      }),
    ],
    invalid: [
      envelope('search.anomaly.v1', 1, {
        userId: s.ID,
        kind: 'same_target',
        count: 5,
        windowHours: 24,
        recentAnomalies: 2,
        at: s.TS,
        targetId: s.ID2,
      }),
      envelope('search.anomaly.v1', 1, {
        userId: s.ID,
        kind: 'curiosity',
        count: 5,
        windowHours: 24,
        recentAnomalies: 2,
        at: s.TS,
      }),
    ],
  },
  'event.radar.anomaly.v1': {
    valid: [
      envelope('radar.anomaly.v1', 1, {
        userId: s.ID,
        kind: 'speed',
        count: 3,
        windowHours: 24,
        at: s.TS,
      }),
    ],
    invalid: [
      envelope('radar.anomaly.v1', 1, {
        userId: s.ID,
        kind: 'speed',
        count: 3,
        windowHours: 24,
        at: s.TS,
        speedMps: 80,
      }),
    ],
  },
  'event.feature.restricted.v1': {
    valid: [
      envelope('feature.restricted.v1', 1, {
        userId: s.ID,
        feature: 'radar',
        restrictionId: s.ID2,
        restrictedAt: s.TS,
      }),
    ],
    invalid: [
      envelope('feature.restricted.v1', 1, {
        userId: s.ID,
        feature: 'chat',
        restrictionId: s.ID2,
        restrictedAt: s.TS,
      }),
    ],
  },
  'event.feature.restriction_lifted.v1': {
    valid: [
      envelope('feature.restriction_lifted.v1', 1, {
        userId: s.ID,
        feature: 'radar',
        restrictionId: s.ID2,
        liftedAt: s.TS,
      }),
    ],
    invalid: [envelope('feature.restriction_lifted.v1', 1, { userId: s.ID, feature: 'radar' })],
  },
  'event.user.erasure_deferred.v1': {
    valid: [envelope('user.erasure_deferred.v1', 1, { userId: s.ID, deletedAt: s.TS })],
    invalid: [envelope('user.erasure_deferred.v1', 1, { userId: 'u1', deletedAt: s.TS })],
  },
  'job.safety.slaTick': { valid: [{}], invalid: [{ limit: 5 }] },
  'job.safety.faceTemplateTick': { valid: [{}], invalid: [{ limit: 5 }] },
  'job.identity.graduationTick': { valid: [{}], invalid: [{ limit: 5 }] },
  'job.clubs.tick': { valid: [{}], invalid: [{ limit: 5 }] },
  'job.search.tick': { valid: [{}], invalid: [{ x: 1 }] },
  'job.search.purgeActivity': { valid: [{}], invalid: [{ x: 1 }] },
  'job.profiles.photoVisibility': { valid: [{ userId: s.ID }], invalid: [{ userId: 'x' }, {}] },
  'job.profiles.privacyTick': { valid: [{}], invalid: [{ limit: 5 }] },
  'job.profiles.privacyNightly': { valid: [{}], invalid: [{ limit: 5 }] },
  'job.gossip.moderate': { valid: [{ postId: s.ID }], invalid: [{ postId: 'x' }, {}] },
  'job.gossip.rescan': { valid: [{ version: 3 }], invalid: [{ version: -1 }, {}] },
  'job.gossip.tick': { valid: [{}], invalid: [{ limit: 5 }] },
  'job.gossip.nightly': { valid: [{}], invalid: [{ limit: 5 }] },
  'job.radar.sweep': { valid: [{}], invalid: [{ limit: 5 }] },
  'job.discovery.tasteSnapshot': { valid: [{}], invalid: [{ limit: 5 }] },
  'job.discovery.metricsDaily': { valid: [{}], invalid: [{ limit: 5 }] },
  'job.discovery.fairnessMonthly': { valid: [{}], invalid: [{ limit: 5 }] },
  'job.discovery.interactionsMaintenance': { valid: [{}], invalid: [{ limit: 5 }] },
  'job.discovery.buildDeck': {
    valid: [{ userId: s.ID, reason: 'refill' }],
    invalid: [{ userId: s.ID, reason: 'because' }],
  },
  'job.matching.writePasses': {
    valid: [{ passes: [{ swiperId: s.ID, targetId: s.ID2, swipedAt: s.TS }] }],
    invalid: [{ passes: [] }],
  },
  'job.matching.purgePasses': {
    valid: [{ partition: 15, olderThan: s.TS }],
    invalid: [{ partition: 16, olderThan: s.TS }],
  },
  'job.chat.retentionTick': { valid: [{}], invalid: [{ olderThan: 'x' }] },
  'job.notifications.likesDigest': { valid: [{}], invalid: [{ userId: 'x' }] },
  'job.notifications.retentionTick': { valid: [{}], invalid: [{ days: 90 }] },
  'job.safety.retentionTick': { valid: [{}], invalid: [{ days: 1 }] },
  'job.admin.retentionTick': { valid: [{}], invalid: [{ years: 2 }] },
  'job.platform.consistencyCheck': { valid: [{}], invalid: [{ check: 'all' }] },
  'job.media.reviewAlert': { valid: [{}], invalid: [{ hours: 48 }] },
  'job.matching.flushPasses': { valid: [{}], invalid: [{ now: true }] },
  'job.matching.retentionTick': { valid: [{}], invalid: [{ partition: 1 }] },
  'job.media.retentionTick': { valid: [{}], invalid: [{ olderThan: 'now' }] },
  'job.media.processImage': {
    valid: [{ uploadId: s.ID, userId: s.ID2 }],
    invalid: [{ uploadId: s.ID }],
  },
  'job.notifications.sendPush': {
    valid: [{ deliveryId: s.ID, userId: s.ID2, template: 'match.new', params: { name: 'Aditi' } }],
    invalid: [{ deliveryId: s.ID, userId: s.ID2, template: 'marketing', params: {} }],
  },
  'job.notifications.checkReceipts': {
    valid: [{ ticketIds: ['t1'] }],
    invalid: [{ ticketIds: [] }],
  },
  'job.identity.retention': {
    valid: [{ task: 'sessions', olderThan: s.TS }],
    invalid: [{ task: 'outbox', olderThan: s.TS }],
  },
  'job.platform.retention': {
    valid: [{ task: 'outbox', olderThan: s.TS }],
    invalid: [{ task: 'everything', olderThan: s.TS }],
  },
};

/** Pipeline step shapes, keyed `pipeline.<name>.input|output`. @type {Fixtures} */
export const pipelineFixtures = {
  'pipeline.discovery.candidateFilters.input': {
    valid: [{ viewer: s.candidate, candidates: [s.candidate] }],
    invalid: [{ viewer: s.candidate }],
  },
  'pipeline.discovery.candidateFilters.output': {
    valid: [{ candidates: [], removed: [{ userId: s.ID, reason: 'blocked' }] }],
    invalid: [{ candidates: [], removed: [{ userId: s.ID, reason: 'Blocked!' }] }],
  },
  'pipeline.discovery.scorers.input': {
    valid: [{ viewer: s.candidate, candidate: s.candidate }],
    invalid: [{ viewer: s.candidate, candidate: { ...s.candidate, age: 17 } }],
  },
  'pipeline.discovery.scorers.output': {
    valid: [{ score: 0.7, reason: 'recently active' }],
    invalid: [{ score: 1.5, reason: 'x' }],
  },
  'pipeline.chat.messageFilters.input': {
    valid: [{ conversationId: s.ID, senderId: s.ID, recipientId: s.ID2, kind: 'text', body: 'hi' }],
    invalid: [{ conversationId: s.ID, senderId: s.ID, kind: 'text', body: 'hi' }],
  },
  'pipeline.chat.messageFilters.output': {
    valid: [
      { allow: true, body: 'hi' },
      { allow: false, code: 'MESSAGE_REJECTED' },
    ],
    invalid: [{ allow: false, code: 'NOPE' }],
  },
  'pipeline.profiles.coverFaceCheck.input': {
    valid: [{ userId: s.ID, photoKey: 'photos/k/p_1080.webp' }],
    invalid: [{ userId: s.ID }, { userId: s.ID, photoKey: '' }],
  },
  'pipeline.profiles.coverFaceCheck.output': {
    valid: [{ result: 'match' }, { result: 'no_template' }],
    invalid: [{ result: 'maybe' }, { match: true }],
  },
  'pipeline.safety.contentChecks.input': {
    valid: [{ userId: s.ID, kind: 'photo', objectKey: 'uploads/raw/x', contentType: 'image/webp' }],
    invalid: [{ userId: s.ID, kind: 'video', objectKey: 'x', contentType: 'image/webp' }],
  },
  'pipeline.safety.contentChecks.output': {
    valid: [{ verdict: 'review', reasons: ['suggestive'], provider: 'dev' }],
    invalid: [{ verdict: 'unsure', reasons: [], provider: 'dev' }],
  },
  'pipeline.safety.reportEvidence.input': {
    valid: [
      { reporterId: s.ID, targetId: s.ID2, context: 'chat', conversationId: s.ID },
      { reporterId: s.ID, targetId: s.ID2, context: 'profile', conversationId: null },
    ],
    invalid: [{ reporterId: s.ID, targetId: s.ID2, context: 'feed', conversationId: null }],
  },
  'pipeline.safety.reportEvidence.output': {
    valid: [
      { messages: [s.message], refuse: null },
      { messages: [], refuse: 'NOT_A_MEMBER' },
    ],
    invalid: [{ messages: [], refuse: 'BLOCKED' }],
  },
  'pipeline.safety.contentEvidence.input': {
    valid: [{ reporterId: s.ID, targetType: 'post', targetRef: s.ID2, photoIndexes: [0, 2] }],
    invalid: [{ reporterId: s.ID, targetType: 'user', targetRef: s.ID2, photoIndexes: [] }],
  },
  'pipeline.safety.contentEvidence.output': {
    valid: [
      { snapshot: { body: 'Debate finals' }, imageIds: [s.ID], refuse: null },
      { snapshot: {}, imageIds: [], refuse: 'NOT_FOUND' },
    ],
    invalid: [{ snapshot: {}, imageIds: [], refuse: 'BLOCKED' }],
  },
  'pipeline.safety.contentAction.input': {
    valid: [
      {
        action: 'disable',
        targetType: 'club',
        targetRef: s.ID,
        imageIds: [],
        reportId: s.ID2,
        reason: null,
      },
    ],
    invalid: [
      {
        action: 'ban',
        targetType: 'club',
        targetRef: s.ID,
        imageIds: [],
        reportId: s.ID2,
        reason: null,
      },
    ],
  },
  'pipeline.safety.contentAction.output': {
    valid: [{ applied: true }],
    invalid: [{ applied: 'yes' }],
  },
  'pipeline.profiles.cardFields.input': { valid: [s.card], invalid: [{ ...s.card, photos: [] }] },
  'pipeline.profiles.cardFields.output': { valid: [s.card], invalid: [{ ...s.card, extra: true }] },
};

/** Common building blocks and the remaining top-level schemas. @type {Fixtures} */
export const commonFixtures = {
  ErrorEnvelope: {
    valid: [{ error: s.errorBody }, { error: { ...s.errorBody, details: { field: 'email' } } }],
    invalid: [{ error: { ...s.errorBody, code: 'TEAPOT' } }, { error: s.errorBody, stack: 'at x' }],
  },
  BaseHeaders: {
    valid: [{ 'x-app-version': '1.0.0', 'user-agent': 'x' }],
    invalid: [{}, { 'x-app-version': 'v1' }],
  },
  IdempotentHeaders: {
    valid: [{ 'x-app-version': '1.0.0', 'idempotency-key': s.UUID4 }],
    invalid: [
      { 'x-app-version': '1.0.0' },
      { 'x-app-version': '1.0.0', 'idempotency-key': 'short' },
    ],
  },
  PageQuery: { valid: [{}, { cursor: s.CURSOR, limit: '20' }], invalid: [{ cursor: 'has space' }] },
  Gender: { valid: [0, 1, 2], invalid: [3, '0'] },
  InterestedIn: { valid: [[0], [0, 1, 2]], invalid: [[], [1, 1], [0, 1, 2, 2]] },
  FlagRule: {
    valid: [{ type: 'minAppVersion', version: '1.2.0' }],
    invalid: [{ type: 'minAppVersion' }],
  },
  ConfigResponse: { valid: [s.config], invalid: [{ ...s.config, limits: undefined }] },
  SectionDefinitionSchema: {
    valid: [
      {
        type: 'prompts',
        schemaVersion: 1,
        data: z.strictObject({ answer: z.string() }),
        owner: 'profiles',
      },
    ],
    invalid: [{ type: 'prompts', schemaVersion: 1, data: {}, owner: 'profiles' }],
  },
};

/** Env samples (strings, as process.env provides them). */
const baseEnv = {
  DATABASE_URL: 'postgres://u:p@localhost:5432/vouch',
  REDIS_URL: 'redis://localhost:6379',
  EMAIL_HMAC_SECRET: 'x'.repeat(32),
  JWT_SIGNING_KEYS: '[]',
  JWT_ACTIVE_KID: 'k1',
  COOKIE_SECRET: 'y'.repeat(32),
  R2_ENDPOINT: 'http://localhost:8333',
  R2_ACCESS_KEY_ID: 'vouch-local',
  R2_SECRET_ACCESS_KEY: 'vouch-local-secret',
  R2_BUCKET: 'vouch',
  CDN_BASE_URL: 'http://localhost:8333/vouch',
};

/** @type {Fixtures} */
export const envFixtures = {
  EnvSchema: {
    valid: [
      baseEnv,
      {
        ...baseEnv,
        ROLE: 'worker',
        PORT: '8080',
        DATABASE_PREPARE: 'false',
        CORS_ORIGINS: 'https://a.example.com, https://b.example.com',
        TRUSTED_PROXIES: '10.0.0.0/8, 203.0.113.7, 2001:db8::/32',
      },
      {
        ...baseEnv,
        NODE_ENV: 'production',
        R2_ENDPOINT: undefined,
        R2_ACCOUNT_ID: 'acct',
        CDN_BASE_URL: 'https://cdn.example.com',
        EMAIL_PROVIDER: 'resend',
        RESEND_API_KEY: 're_x',
        EMAIL_FROM: 'no-reply@example.com',
        CAPTCHA_PROVIDER: 'turnstile',
        TURNSTILE_SECRET_KEY: 'ts',
        PUSH_PROVIDER: 'expo',
        MODERATION_PROVIDER: 'rekognition',
        MODERATION_API_KEY: 'mk',
        MODERATION_AWS_ACCESS_KEY_ID: 'AKIAEXAMPLE',
        ADMIN_TOTP_KEY: 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=',
        // Phase 15A: real SMS and face providers and the PII keys (placeholders, not secrets).
        WEB_APP_URL: 'https://app.example.com',
        PII_ENCRYPTION_KEY: 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=',
        PHONE_HMAC_SECRET: 'p'.repeat(32),
        SMS_PROVIDER: 'msg91',
        MSG91_AUTH_KEY: 'msg91-placeholder',
        MSG91_TEMPLATE_ID: 'tmpl',
        DLT_ENTITY_ID: '1101000000000000000',
        FACE_PROVIDER: 'rekognition',
        FACE_AWS_ACCESS_KEY_ID: 'AKIAEXAMPLE2',
        FACE_AWS_SECRET_ACCESS_KEY: 'face-secret-placeholder',
        FACE_LIVENESS_CLIENT_ROLE_ARN: 'arn:aws:iam::123456789012:role/vouch-liveness',
      },
    ],
    invalid: [
      { ...baseEnv, DATABASE_URL: 'mysql://x' },
      { ...baseEnv, EMAIL_HMAC_SECRET: 'short' },
      { ...baseEnv, NODE_ENV: 'production' },
      { ...baseEnv, SMS_PROVIDER: 'msg91' },
      { ...baseEnv, FACE_PROVIDER: 'rekognition' },
      { ...baseEnv, PII_ENCRYPTION_KEY: 'too-short' },
      { ...baseEnv, EMAIL_PROVIDER: 'resend', EMAIL_FROM: 'a@example.com' },
      { ...baseEnv, R2_ENDPOINT: undefined },
      { ...baseEnv, IMAGE_WORKER_CONCURRENCY: '0' },
      { ...baseEnv, UPLOAD_MAX_BYTES: '20000000' },
      { ...baseEnv, PHOTOS_MAX: '7' },
      { ...baseEnv, MODERATION_PROVIDER: 'rekognition', MODERATION_API_KEY: 'k' },
      { ...baseEnv, MODERATION_REVIEW_CONFIDENCE: '90' },
      { ...baseEnv, MODERATION_AWS_REGION: 'mumbai' },
      { ...baseEnv, TRUSTED_PROXIES: '10.0.0.0/8, not-an-ip' },
      { ...baseEnv, RATE_LIMIT_USER_MINUTE: '0' },
      { ...baseEnv, CHAT_MAX_LINKS_PER_MESSAGE: '11' },
      { ...baseEnv, ADMIN_TOTP_KEY: 'short' },
      { ...baseEnv, REPORT_AUTOHIDE_REPORTERS: '0' },
    ],
  },
};

// Phase 19: Gossip on in production needs the real text-moderation provider (ADR 0073).
const productionEnv = /** @type {any} */ (envFixtures.EnvSchema.valid[2]);
const gossipOn = {
  ...productionEnv,
  GOSSIP_ENABLED: 'true',
  TEXT_MODERATION_PROVIDER: 'openai',
  OPENAI_API_KEY: 'sk-placeholder',
  SUPPORT_EMAIL: 'help@vouch.test',
};
envFixtures.EnvSchema.valid.push(gossipOn);
envFixtures.EnvSchema.invalid.push(
  { ...gossipOn, TEXT_MODERATION_PROVIDER: 'fake' },
  { ...gossipOn, OPENAI_API_KEY: undefined },
  { ...gossipOn, OPENAI_MODERATION_ENDPOINT: 'http://localhost:9999/v1/moderations' },
  { ...gossipOn, SUPPORT_EMAIL: 'help@vouch.example' },
);

// Phase 21: Search on in production needs its two secrets (ADR 0092).
const searchOn = {
  ...productionEnv,
  SEARCH_ENABLED: 'true',
  SEARCH_RANK_SECRET: 'search-rank-secret-0123456789abcdef0123',
  SEARCH_LOG_SECRET: 'search-log-secret-0123456789abcdef0123',
};
envFixtures.EnvSchema.valid.push(searchOn);
envFixtures.EnvSchema.invalid.push(
  { ...searchOn, SEARCH_RANK_SECRET: undefined },
  { ...searchOn, SEARCH_LOG_SECRET: undefined },
);
