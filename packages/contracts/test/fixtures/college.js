// @ts-check
import * as s from './samples.js';

/** Phase 26: College Hub and campus fixtures. */
const CAMPUS = { id: s.UUID4, name: 'Sector 62', slug: 'sector-62' };
const CAMPUS2 = { id: s.ID2, name: 'Sector 128', slug: 'sector-128' };
export const CAMPUS_CONTEXT = {
  cluster: { id: s.ID2, name: 'Delhi NCR' },
  college: { id: s.ID, name: 'Jaypee Institute of Information Technology', shortName: 'JIIT' },
  campus: CAMPUS,
  campuses: [CAMPUS, CAMPUS2],
  needsCampus: false,
  label: 'JIIT · Sector 62',
  pendingRequest: null,
};
const PICKER = { ...CAMPUS_CONTEXT, campus: null, needsCampus: true, label: 'JIIT' };
const PENDING = {
  ...CAMPUS_CONTEXT,
  pendingRequest: { id: s.ID, toCampus: CAMPUS2, status: 'pending', createdAt: s.TS },
};
const context = {
  valid: [CAMPUS_CONTEXT, PICKER, PENDING],
  invalid: [
    { ...CAMPUS_CONTEXT, email: 'a@b.c' },
    { ...CAMPUS_CONTEXT, campuses: undefined },
  ],
};
const ADMIN_ROW = {
  id: s.ID,
  userId: s.PUBLIC_ID,
  college: 'JIIT',
  fromCampus: 'Sector 62',
  toCampus: 'Sector 128',
  reason: 'Moved hostels',
  status: 'pending',
  note: null,
  createdAt: s.TS,
  reviewedAt: null,
};

export const collegeFixtures = {
  'getMyCampus.response': context,
  'setMyCampus.body': { valid: [{ campusId: s.UUID4 }], invalid: [{ campusId: 'x' }, {}] },
  'setMyCampus.response': context,
  'requestCampusChange.body': {
    valid: [{ campusId: s.UUID4 }, { campusId: s.UUID4, reason: 'Moved hostels' }],
    invalid: [{ campusId: s.UUID4, reason: 'x'.repeat(501) }, {}],
  },
  'requestCampusChange.response': context,
  'cancelCampusChange.response': context,
  'adminListCampusRequests.query': {
    valid: [{}, { status: 'approved', limit: 10 }],
    invalid: [{ status: 'cancelled' }],
  },
  'adminListCampusRequests.response': {
    valid: [{ items: [ADMIN_ROW], nextCursor: null }],
    invalid: [{ items: [{ ...ADMIN_ROW, email: 'a@b.c' }], nextCursor: null }],
  },
  'adminDecideCampusRequest.params': { valid: [{ id: s.ID }], invalid: [{ id: '1' }] },
  'adminDecideCampusRequest.body': {
    valid: [{ decision: 'approved' }, { decision: 'rejected', note: 'No proof' }],
    invalid: [{ decision: 'maybe' }, {}],
  },
  'adminDecideCampusRequest.response': {
    valid: [{ ...ADMIN_ROW, status: 'approved', reviewedAt: s.TS }],
    invalid: [{ ...ADMIN_ROW, status: 'unknown' }],
  },
};
