// @ts-check
import { describe, expect, it } from 'vitest';
import manifest from '../manifest.js';

describe('gossip module', () => {
  it('has a valid manifest', () => {
    expect(manifest.name).toBe('gossip');
  });
});
