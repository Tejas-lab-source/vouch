// @ts-check
// Feature strings load with their chunks in the app; tests render parts directly, so all are here.
import '@vouch/i18n/all';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Vitest globals are off, so Testing Library cannot register its own cleanup.
afterEach(() => cleanup());
