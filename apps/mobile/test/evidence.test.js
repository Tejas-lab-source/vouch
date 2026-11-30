// @ts-check
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Owner, decision 30 (checked on the source; no device here): screenshots stay blocked or
 * warned, and evidence is saved with "Download this chat" instead. It is reachable from the
 * chat header before any report, from the report sheet, and from the victim help screen.
 */
const read = (/** @type {string} */ path) =>
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed source paths
  readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

describe('saving evidence on mobile', () => {
  it('the chat header and the report sheet offer "Download this chat"', () => {
    const actions = read('features/card-safety/CardSafetyActions.jsx');
    // Header (compact icon button), next to Report and Block: no report needed.
    expect(actions).toContain('<DownloadChat compact conversationId={conversationId} />');
    // The full-size header button, and the report sheet before and after sending.
    expect(actions.match(/<DownloadChat conversationId=\{conversationId\}/g)?.length).toBe(3);
  });

  it('the victim help screen offers it, for the chat or a chosen chat, and says to use it', () => {
    const help = read('pages/safety-help/VictimHelpScreen.jsx');
    expect(help).toContain("'help.saveEvidence'");
    expect(help).not.toContain('help.screenshots');
    expect(help).toContain('<DownloadChat conversationId={conversationId}');
    expect(help).toContain('<ChatPicker t={t} />');
  });

  it('the download shares the chat out of the app as text, with a name', () => {
    const entity = read('entities/conversation-export/DownloadChat.jsx');
    expect(entity).toContain('Share.share');
    expect(entity).toContain("label ?? t('help.download')");
  });
});
