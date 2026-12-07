// @ts-check
import { adminExportGossipCorpus } from '@vouch/api-client';
import { t } from '@vouch/i18n';
import { Button, Toast } from '@vouch/ui-web';
import { useState } from 'react';

/**
 * The lines of the corpus file: one JSON object per line, `{text, expect, kind, month}`. The
 * evaluation script reads them with `--corpus FILE`.
 * @param {{ text: string, expect: string, kind: string, month: string }[]} items
 */
export const corpusLines = (items) =>
  items
    .map((i) => JSON.stringify({ text: i.text, expect: i.expect, kind: i.kind, month: i.month }))
    .join('\n') + (items.length > 0 ? '\n' : '');

/**
 * Downloads the beta corpus (admins): text people decided on, labelled safe or unsafe, with no
 * author, post id or exact time. The server audits each export. The file holds post text, so it
 * is saved by the browser and nowhere else.
 * @param {{ client: import('@vouch/api-client').ApiClient }} props
 */
export function CorpusExport({ client }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(
    /** @type {{ text: string, tone: 'success' | 'error' } | null} */ (null),
  );
  async function run() {
    setBusy(true);
    setMessage(null);
    try {
      const data = await adminExportGossipCorpus(client, { query: { limit: 2000 } });
      const url = URL.createObjectURL(
        new Blob([corpusLines(data.items)], { type: 'application/x-ndjson' }),
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = 'gossip-eval-corpus.local.jsonl';
      link.click();
      URL.revokeObjectURL(url);
      setMessage({
        text: t('admin.corpus.done', {
          count: data.items.length,
          undecided: data.undecided,
          excluded: data.excludedForIdentity,
        }),
        tone: 'success',
      });
    } catch {
      setMessage({ text: t('common.error'), tone: 'error' });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="a-row">
      <Button variant="secondary" loading={busy} onClick={() => void run()}>
        {t('admin.corpus.export')}
      </Button>
      {message ? <Toast tone={message.tone} message={message.text} /> : null}
    </div>
  );
}
