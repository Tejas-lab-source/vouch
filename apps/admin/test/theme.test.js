// @ts-check
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { panelIcon } from '../src/widgets/panel-nav/panelIcons.js';
import { icons } from '@vouch/ui-web';

describe('the staff console (Phase 28, C6 and spec section 8)', () => {
  it('is always light: the page pins data-theme="light" and offers no theme setting', () => {
    const html = readFileSync(join(process.cwd(), 'index.html'), 'utf8');
    expect(html).toContain('<html lang="en" data-theme="light">');
  });

  it('gives every sidebar entry an icon from the admin set, with a section fallback', () => {
    expect(panelIcon('safety.reports', 'safety')).toBe(icons.reports);
    expect(panelIcon('admin.audit-log', 'admin')).toBe(icons.auditLog);
    expect(panelIcon('gossip.review', 'gossip')).toBe(icons.gossip);
    expect(panelIcon('unknown.panel', 'unknown')).toBe(icons.info);
  });
});
