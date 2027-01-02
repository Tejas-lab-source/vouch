// @ts-check

/**
 * Phase 34 (Meet here): one optional campus map image per campus, kept in the repo (no outside
 * map service). The file lives at `apps/web/public/campus-maps/<campusId>.svg` and is listed
 * here; a campus without an entry shows the list only. Do NOT add a real map or real places for
 * any college without the owner's go-ahead: only fake maps for local seed and tests belong here.
 */
export const MEET_MAPS = new Map([
  // Local seed and tests only: a made-up campus drawing (apps/web/public/campus-maps/demo.svg),
  // used for the seed's demo campus id below. Not a real place.
  ['01936f3e-0000-7000-8000-00000000c0de', '/campus-maps/demo.svg'],
]);

/** @param {string} campusId @returns {string | null} */
export const meetMapOf = (campusId) => MEET_MAPS.get(campusId) ?? null;
