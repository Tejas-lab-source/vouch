// @ts-check
import { z } from 'zod';

/**
 * Radar constants shared by the API and the clients (Phase 18, ADRs 0064 to 0070).
 */

/**
 * The version of the Radar consent text (ADR 0070). It is stored with the consent record. A new
 * text gets a new version, and Radar asks for consent again (only Radar).
 */
export const RADAR_CONSENT_VERSION = '2026-12-radar-draft-2';

/**
 * Who can see me on Radar (ADR 0067). There is no default: the first-use screen asks, and Radar
 * cannot start until `matches_only` or `all_students` is chosen. `nobody` is available later, in
 * Settings.
 */
export const RadarVisibility = z.enum(['nobody', 'matches_only', 'all_students']);

/** The distance bands (ADR 0064). Nothing finer is ever returned. */
export const RadarBand = z.enum(['very_close', 'nearby', 'around']);

/** The features a restriction can name (ADR 0069). */
export const RestrictableFeature = z.enum(['radar', 'gossip', 'search', 'events_host']);

/**
 * What a client is told about its own visibility. One generic word covers every reason the
 * person is not on the map (a private place, the hourly limit, a restriction pending review);
 * the reason, thresholds and counts are never sent (owner decision, Stage 1 review).
 */
export const RadarState = z.enum(['off', 'visible', 'hidden']);

/**
 * Phase 29 (ADR 0132): Radar ON is the person's durable choice; their live presence on the map is
 * separate and expires when the phone stops sending positions.
 * - `waiting`: on, no position accepted yet (or the phone went quiet: presence expired)
 * - `visible`: on and shown to others
 * - `hidden`: on but not shown (one generic word, as for `RadarState`)
 */
export const RadarLive = z.enum(['waiting', 'visible', 'hidden']);

/** Maximum session length a client may ask for, in minutes (the server clamps to its own limit). */
export const RADAR_SESSION_MAX_MINUTES_CAP = 240;
