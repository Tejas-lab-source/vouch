// @ts-check
import { defineConfig } from 'vitest/config';

/** Mobile unit and component tests: every feature's strings are registered first. */
export default defineConfig({
  test: {
    setupFiles: ['./test/setup.js'],
  },
});
