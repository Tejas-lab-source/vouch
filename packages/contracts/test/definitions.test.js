// @ts-check
import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import {
  CLIENT_EVENTS,
  defineEndpoint,
  defineEvent,
  ENDPOINTS,
  ERROR_STATUS,
  EVENT_NAME,
  EVENTS,
  GENDER,
  Message,
} from '../src/index.js';

const base = {
  id: 'testEndpoint',
  module: 'test',
  auth: /** @type {const} */ ('user'),
  summary: 'test',
  response: { status: 200, schema: z.strictObject({}) },
};

describe('endpoint definitions', () => {
  it('every path is under /v1 and every id and route is unique', () => {
    // Phase 26: +6 (campus and the campus change queue).
    // Phase 26D: +12 (directory, team, notify, club pins, page details, members, invites).
    // Phase 26 contracts fix: +2 (getEventV2, updateEventV2 beside v1).
    // Phase 26 follow-up: +1 (createClubPageUpload).
    // Phase 29A: +3 (get, enable and disable Radar presence).
    // Phase 29C: +5 (search, campus map, and the three campus-area staff routes).
    // Phase 29D: +2 (Radar Like/Pass and Incoming Likes).
    // Phase 30 owner fix 1: +2 (failed face templates: list, staff retry).
    // Upload fix (ADR 0146): +2 (verification image and media content through the API).
    expect(ENDPOINTS.length).toBe(341);
    for (const endpoint of ENDPOINTS) expect(endpoint.path.startsWith('/v1/')).toBe(true);
    expect(new Set(ENDPOINTS.map((e) => e.id)).size).toBe(ENDPOINTS.length);
    expect(new Set(ENDPOINTS.map((e) => `${e.method} ${e.path}`)).size).toBe(ENDPOINTS.length);
  });

  it('every POST documents its idempotency key and every error code has a status', () => {
    for (const endpoint of ENDPOINTS) {
      if (endpoint.method === 'POST') expect(endpoint.idempotency).not.toBe('none');
      for (const code of endpoint.errors) expect(Object.hasOwn(ERROR_STATUS, code)).toBe(true);
    }
  });

  it('refuses a POST without an idempotency key', () => {
    expect(() =>
      defineEndpoint({ ...base, method: 'POST', path: '/v1/things', idempotency: 'none' }),
    ).toThrow(/idempotency/);
  });

  it('refuses path params that do not match the params schema', () => {
    expect(() => defineEndpoint({ ...base, method: 'GET', path: '/v1/things/{id}' })).toThrow(
      /params/,
    );
  });

  it('refuses body idempotency on a field the body does not have', () => {
    expect(() =>
      defineEndpoint({
        ...base,
        method: 'POST',
        path: '/v1/things',
        idempotency: 'body',
        idempotencyField: 'thingId',
        body: z.strictObject({ name: z.string() }),
      }),
    ).toThrow(/idempotencyField/);
  });

  it('refuses unknown error codes', () => {
    expect(() =>
      defineEndpoint({
        ...base,
        method: 'GET',
        path: '/v1/things',
        errors: /** @type {any} */ (['TEAPOT']),
      }),
    ).toThrow();
  });
});

describe('events', () => {
  it('defines the 63 v1 events, all named noun.verb.vN', () => {
    expect(Object.keys(EVENTS).sort()).toEqual(
      [
        'appeal.decided.v1',
        'chat.game_ended.v1',
        'chat.game_nudge.v1',
        'chat.game_started.v1',
        'audit.recorded.v1',
        'club.access_decided.v1',
        'club.grant_ended.v1',
        'club.grant_expiring.v1',
        'club.handover_decided.v1',
        'club.post_moderated.v1',
        'club.post_notified.v1',
        'conversation.milestone.v1',
        'deck.served.v1',
        'discovery.settings_changed.v1',
        'discovery.signals.v1',
        'message.flagged.v1',
        'profile.privacy_changed.v1',
        'report.content_disabled.v1',
        'report.sla_alert.v1',
        'user.warned.v1',
        'event.approved.v1',
        'event.cancelled.v1',
        'event.created.v1',
        'event.join_approved.v1',
        'feature.restricted.v1',
        'radar.anomaly.v1',
        // Phase 29 (ADR 0136): a new Radar like that made no match (one generic push).
        'radar.like_received.v1',
        'search.anomaly.v1',
        'search.discoverability_changed.v1',
        'freenow.wave_received.v1',
        'gossip.post_live.v1',
        'gossip.post_held.v1',
        'gossip.post_blocked.v1',
        'gossip.threat_blocked.v1',
        'gossip.post_hidden.v1',
        'user.gossip_consent_withdrawn.v1',
        'feature.restriction_lifted.v1',
        'user.radar_consent_withdrawn.v1',
        'verification.requested.v1',
        'host.approved.v1',
        'match.created.v1',
        'match.unmatched.v1',
        'message.created.v1',
        'photo.approved.v1',
        'photo.rejected.v1',
        'photo.uploaded.v1',
        'profile.onboarded.v1',
        'profile.text_flagged.v1',
        'profile.updated.v1',
        'report.created.v1',
        'swipe.recorded.v1',
        'user.banned.v1',
        'user.biometric_withdrawn.v1',
        'user.blocked.v1',
        'user.created.v1',
        'user.deleted.v1',
        'user.erasure_deferred.v1',
        'user.graduation_changed.v1',
        'user.signed_in.v1',
        'user.unbanned.v1',
        'verification.decided.v1',
        'verification.face_passed.v1',
        'verification.student_confirmed.v1',
      ].sort(),
    );
    for (const name of Object.keys(EVENTS)) expect(name).toMatch(EVENT_NAME);
  });

  it('refuses a badly named event', () => {
    expect(() =>
      defineEvent({
        name: 'userCreated',
        producer: 'identity',
        description: 'x',
        payload: z.strictObject({}),
      }),
    ).toThrow(/noun\.verb\.vN/);
  });

  it('never carries a message body in message.created.v1', () => {
    expect(Object.keys(EVENTS['message.created.v1'].payload.shape)).not.toContain('body');
  });
});

describe('owner decisions encoded in the contracts', () => {
  it('gender codes are 0 woman, 1 man, 2 non-binary', () => {
    expect(GENDER).toEqual({ WOMAN: 0, MAN: 1, NON_BINARY: 2 });
  });

  it('a message is identified by (conversationId, seq) with no separate id', () => {
    expect(Object.keys(Message.shape)).not.toContain('id');
    expect(Object.keys(Message.shape)).toEqual(expect.arrayContaining(['conversationId', 'seq']));
  });

  it('the message.send ack is { ok: true, clientMsgId, seq, createdAt } or { ok: false, error }', () => {
    const ack = CLIENT_EVENTS['message.send'].ack;
    const createdAt = '2026-11-21T10:00:00Z';
    const clientMsgId = '3b241101-e2bb-4255-8caf-4136c566a962';
    expect(ack.parse({ ok: true, clientMsgId, seq: 1, createdAt })).toEqual({
      ok: true,
      clientMsgId,
      seq: 1,
      createdAt,
    });
    expect(
      ack.safeParse({ ok: false, error: { code: 'BLOCKED', message: 'Blocked', requestId: 'r' } })
        .success,
    ).toBe(true);
  });

  it('documents that SIGNUP_DETAILS_REQUIRED does not consume the code', () => {
    const verify = ENDPOINTS.find((e) => e.id === 'verifyOtp');
    expect(verify?.description).toMatch(/NOT consumed/);
    expect(verify?.description).toMatch(/does NOT count as a failed attempt/);
  });

  it('documents the refresh cookie attributes', () => {
    const refresh = ENDPOINTS.find((e) => e.id === 'refreshTokens');
    expect(refresh?.description).toMatch(/Secure/);
    expect(refresh?.description).toMatch(/SameSite=Strict/);
    expect(refresh?.description).toMatch(/Path=\/v1\/auth\/refresh/);
  });
});
