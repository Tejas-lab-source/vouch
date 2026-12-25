// @ts-check
import { sendRadarPosition } from '@vouch/api-client';
import { createRadarBackgroundSender } from '@vouch/features-core';
import * as TaskManager from 'expo-task-manager';
import { RADAR_TASK, stopRadarBackground } from '../shared/lib/radar-background.js';
import { getServices } from './services.js';

/**
 * Phase 29 (ADR 0133): Radar's background location task. It is defined here, at module scope,
 * and this module is the first import of the root layout, so the OS can wake the app with no
 * screen and still find the task. It uses the app's one session (access token in memory,
 * refresh token in secure storage): a cold start refreshes once, shared with everything else.
 *
 * Positions are never logged, stored or kept: each one goes from the OS to the server in one
 * call. A "Radar is not on for you" answer (`RADAR_NOT_ACTIVE` and friends) stops the task.
 */
const sender = createRadarBackgroundSender({
  send: (position) => sendRadarPosition(getServices().client, { body: position }),
  stop: stopRadarBackground,
});

if (!TaskManager.isTaskDefined(RADAR_TASK)) {
  TaskManager.defineTask(RADAR_TASK, async ({ data, error }) => {
    // An OS error carries no position; the next update tries again. Nothing is logged.
    if (error) return;
    await sender.handle(/** @type {any} */ (data));
  });
}

// Signing out (or a session ended elsewhere) stops the task at once.
getServices().session.subscribe((signedIn) => {
  if (!signedIn) void stopRadarBackground();
});
