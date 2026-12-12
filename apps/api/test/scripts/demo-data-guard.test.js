// @ts-check
import { describe, expect, it } from 'vitest';
import { PRODUCTION_OVERRIDE_FLAG, productionGuard } from '../../scripts/demo-data.js';

describe('demo data production guard', () => {
  it('lets add and remove run outside production', () => {
    expect(productionGuard('add', { NODE_ENV: 'development' }, [])).toBeNull();
    expect(productionGuard('remove', {}, [])).toBeNull();
  });

  it('never adds demo data to production, even with the override flag', () => {
    expect(productionGuard('add', { NODE_ENV: 'production' }, [])).toMatch(/refusing/);
    expect(productionGuard('add', { NODE_ENV: 'production' }, [PRODUCTION_OVERRIDE_FLAG])).toMatch(
      /refusing/,
    );
  });

  it('removes from production only with the override flag', () => {
    expect(productionGuard('remove', { NODE_ENV: 'production' }, [])).toMatch(
      PRODUCTION_OVERRIDE_FLAG,
    );
    expect(
      productionGuard('remove', { NODE_ENV: 'production' }, [PRODUCTION_OVERRIDE_FLAG]),
    ).toBeNull();
  });
});
