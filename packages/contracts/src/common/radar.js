// @ts-check
import { z } from 'zod';

/**
 * Radar constants shared by the API and the clients (Phase 18, ADRs 0064 to 0070).
 */

/**
 * The version of the Radar consent text (ADR 0070). It is stored with the consent record. A new
 * text gets a new version, and Radar asks for consent again (only Radar).
 */
export const RADAR_CONSENT_VERSION = '2026-12-radar-draft-1';

/**
 * Who can see me on Radar (ADR 0067). There is no default: the first-use screen asks, and Radar
 * cannot start until `matches_only` or `all_students` is chosen. `nobody` is available later, in
 * Settings.
 */
export const RadarVisibility = z.enum(['nobody', 'matches_only', 'all_students']);

/** The distance bands (ADR 0064). Nothing finer is ever returned. */
export const RadarBand = z.enum(['very_close', 'nearby', 'around']);

/** The features a restriction can name (ADR 0069). */
export const RestrictableFeature = z.enum(['radar']);
