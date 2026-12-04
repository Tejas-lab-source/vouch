// @ts-check
import { describe, expect, it } from 'vitest';
import { migrationDirs, migrationGlob } from '../../migrations/run.js';

describe('migration folder patterns', () => {
  it('turn a Windows folder path into a forward-slash pattern (backslashes would be glob escapes)', () => {
    expect(migrationGlob('C:\\dev\\vouch\\apps\\api\\migrations\\platform\\')).toBe(
      'C:/dev/vouch/apps/api/migrations/platform/*.sql',
    );
  });

  it('leave a Linux or macOS path as it is', () => {
    expect(migrationGlob('/srv/vouch/apps/api/migrations/platform/')).toBe(
      '/srv/vouch/apps/api/migrations/platform/*.sql',
    );
  });

  it('never contain a backslash for the real folders', () => {
    for (const dir of migrationDirs()) expect(migrationGlob(dir)).not.toContain('\\');
  });
});
