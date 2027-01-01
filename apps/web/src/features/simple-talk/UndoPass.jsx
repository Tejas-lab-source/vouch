// @ts-check
import { UNDO_SECONDS } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button } from '@vouch/ui-web';
import { useEffect, useState } from 'react';

/**
 * Phase 33 (Stage 5, `swipe.undo.v1`): "Undo pass" for 10 seconds after a pass. A like is never
 * offered here (only passes are remembered).
 * @param {{ undo: { card: { userId: string, name: string } | null, undo: () => Promise<boolean>, busy: boolean } }} props
 */
export function UndoPass({ undo }) {
  const [left, setLeft] = useState(UNDO_SECONDS);
  const [failed, setFailed] = useState(false);
  const id = undo.card?.userId ?? null;
  useEffect(() => {
    setLeft(UNDO_SECONDS);
    setFailed(false);
    if (!id) return undefined;
    const tick = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(tick);
  }, [id]);
  if (failed) {
    return (
      <p className="v-field__hint" role="status">
        {t('simple.undo.failed')}
      </p>
    );
  }
  if (!undo.card) return null;
  return (
    <div className="w-undo" role="status">
      <Button
        variant="secondary"
        loading={undo.busy}
        onClick={async () => {
          if (!(await undo.undo())) setFailed(true);
        }}
      >
        {`${t('simple.undo.label')} (${left})`}
      </Button>
    </div>
  );
}
