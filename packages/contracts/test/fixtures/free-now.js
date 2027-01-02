// @ts-check
import * as s from './samples.js';

/** Phase 34 fixtures: Free now and Meet here. No location field is valid anywhere. */

/** @param {string} name @param {unknown} payload */
const envelope = (name, payload) => ({
  id: 42,
  name,
  version: 1,
  occurredAt: s.TS,
  traceId: 'trace-1',
  payload,
});

const ME = { activity: 'chai', audience: 'everyone', endsAt: s.TS };
const PERSON = { card: s.card, activity: 'chai', until: s.TS, waved: false };
const WAVE = { waveId: s.ID, card: s.card, activity: 'walk', until: s.TS };
const PLACE = {
  id: s.ID,
  name: 'Test Canteen',
  note: 'Open 8 am to 8 pm',
  spot: 'Near the front door',
  icon: 'cafe',
  x: 40,
  y: 60.5,
};
const PLAN = {
  id: s.ID2,
  place: PLACE,
  meetAt: s.TS,
  state: 'asked',
  askedByMe: true,
  myStatus: 'not_left',
  theirStatus: 'not_left',
};
const ADMIN_PLACE = {
  ...PLACE,
  campusId: s.ID2,
  campusName: 'Main campus',
  position: 0,
  active: true,
  updatedAt: s.TS,
};
const PLACE_INPUT = { campusId: s.ID2, name: 'Test Canteen', x: 10, y: 20 };
const PLAN_PARAMS = { id: s.ID, planId: s.ID2 };

/** @type {Record<string, { valid: unknown[], invalid: unknown[] }>} */
export const freeNowFixtures = {
  'getFreeNow.response': {
    valid: [
      { state: 'not_free', me: null, people: [], waves: [] },
      { state: 'quiet', me: ME, people: [], waves: [WAVE] },
      { state: 'list', me: ME, people: [PERSON, PERSON, PERSON], waves: [] },
    ],
    invalid: [
      { state: 'list', me: ME, people: [], waves: [], count: 2 },
      { state: 'list', me: ME, people: [{ ...PERSON, distance: 10 }], waves: [] },
      { state: 'nearby', me: null, people: [], waves: [] },
    ],
  },
  'startFreeNow.body': {
    valid: [
      { activity: 'chai', audience: 'everyone' },
      { activity: 'study', audience: 'women' },
      { activity: 'walk', audience: 'matches' },
    ],
    invalid: [
      { activity: 'party', audience: 'everyone' },
      { activity: 'chai', audience: 'men' },
      { activity: 'chai', audience: 'everyone', lat: 28.6 },
    ],
  },
  'startFreeNow.response': { valid: [ME], invalid: [{ ...ME, place: 'canteen' }] },
  'endFreeNow.response': { valid: [{ ok: true }], invalid: [{ ok: false }] },
  'waveFreeNow.body': {
    valid: [{ targetId: s.PUBLIC_ID }],
    invalid: [{ targetId: s.ID }, { targetId: s.PUBLIC_ID, note: 'hi' }],
  },
  'waveFreeNow.response': { valid: [{ ok: true }], invalid: [{ ok: true, matched: true }] },
  'waveBackFreeNow.params': { valid: [{ id: s.ID }], invalid: [{ id: 'abc' }] },
  'waveBackFreeNow.response': { valid: [{ matchId: s.ID }], invalid: [{ matchId: 'x' }] },
  'dismissFreeNowWave.params': { valid: [{ id: s.ID }], invalid: [{ id: 1 }] },
  'dismissFreeNowWave.response': { valid: [{ ok: true }], invalid: [{}] },
  'getFreeNowIntro.params': { valid: [{ id: s.ID }], invalid: [{ id: 'nope' }] },
  'getFreeNowIntro.response': {
    valid: [{ activity: 'chai' }, { activity: null }],
    invalid: [{ activity: 'dance' }, {}],
  },

  'getMeet.params': { valid: [{ id: s.ID }], invalid: [{ id: 'x' }] },
  'getMeet.response': {
    valid: [
      { available: false, places: [], mapUrl: null, plan: null },
      {
        available: true,
        places: [PLACE, { ...PLACE, id: s.ID2 }],
        mapUrl: '/campus-maps/x.svg',
        plan: PLAN,
      },
    ],
    invalid: [
      { available: true, places: [{ ...PLACE, x: 120 }], mapUrl: null, plan: null },
      { available: true, places: [{ ...PLACE, lat: 1 }], mapUrl: null, plan: null },
    ],
  },
  'askMeet.params': { valid: [{ id: s.ID }], invalid: [{}] },
  'askMeet.body': {
    valid: [
      { placeId: s.ID, inMinutes: 0 },
      { placeId: s.ID, inMinutes: 20 },
    ],
    invalid: [
      { placeId: s.ID, inMinutes: 15 },
      { placeId: s.ID, inMinutes: 10, location: 'x' },
    ],
  },
  'askMeet.response': { valid: [PLAN], invalid: [{ ...PLAN, state: 'maybe' }] },
  'answerMeet.params': { valid: [PLAN_PARAMS], invalid: [{ id: s.ID }] },
  'answerMeet.body': {
    valid: [{ answer: 'ok' }, { answer: 'not_today' }],
    invalid: [{ answer: 'other' }],
  },
  'answerMeet.response': { valid: [{ ...PLAN, state: 'accepted' }], invalid: [{}] },
  'setMeetStatus.params': { valid: [PLAN_PARAMS], invalid: [{ planId: s.ID }] },
  'setMeetStatus.body': {
    valid: [{ status: 'on_the_way' }, { status: 'here' }],
    invalid: [{ status: 'not_left' }, { status: 'here', userId: s.ID }],
  },
  'setMeetStatus.response': {
    valid: [{ ...PLAN, state: 'accepted', myStatus: 'here' }],
    invalid: [{ ...PLAN, myStatus: 'near' }],
  },
  'cancelMeet.params': { valid: [PLAN_PARAMS], invalid: [{}] },
  'cancelMeet.response': { valid: [{ ...PLAN, state: 'cancelled' }], invalid: [{ ok: true }] },

  'adminListMeetPlaces.query': {
    valid: [{}, { campusId: s.ID, limit: '20' }],
    invalid: [{ campusId: 'x' }],
  },
  'adminListMeetPlaces.response': {
    valid: [{ items: [ADMIN_PLACE], nextCursor: null }],
    invalid: [{ items: [{ ...ADMIN_PLACE, position: -1 }], nextCursor: null }],
  },
  'adminCreateMeetPlace.body': {
    valid: [PLACE_INPUT, { ...PLACE_INPUT, icon: 'library', active: 'false', position: '3' }],
    invalid: [
      { ...PLACE_INPUT, name: '' },
      { ...PLACE_INPUT, x: 101 },
    ],
  },
  'adminCreateMeetPlace.response': { valid: [ADMIN_PLACE], invalid: [{ ...ADMIN_PLACE, y: -1 }] },
  'adminUpdateMeetPlace.params': { valid: [{ id: s.ID }], invalid: [{ id: '1' }] },
  'adminUpdateMeetPlace.body': {
    valid: [{ ...PLACE_INPUT, active: false }],
    invalid: [{ ...PLACE_INPUT, icon: 'rocket' }],
  },
  'adminUpdateMeetPlace.response': {
    valid: [{ ...ADMIN_PLACE, active: false }],
    invalid: [{ ...ADMIN_PLACE, active: 'no' }],
  },

  'socket.free_now.changed.payload': { valid: [{}], invalid: [{ who: s.ID }] },
  'socket.meet.update.payload': {
    valid: [{ conversationId: s.ID, plan: PLAN }],
    invalid: [{ conversationId: s.ID }, { conversationId: s.ID, plan: { ...PLAN, lat: 1 } }],
  },
  'event.freenow.wave_received.v1': {
    valid: [
      envelope('freenow.wave_received.v1', { senderId: s.ID, targetId: s.ID2, wavedAt: s.TS }),
    ],
    invalid: [envelope('freenow.wave_received.v1', { senderId: s.ID, wavedAt: s.TS })],
  },
};
