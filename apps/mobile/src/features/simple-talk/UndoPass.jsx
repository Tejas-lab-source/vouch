// @ts-check
import { UNDO_SECONDS } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Text } from '@vouch/ui-native';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

/**
 * Phase 33 (Stage 5, `swipe.undo.v1`): "Undo pass" for 10 seconds after a pass. Never for a like.
 * @param {{ undo: { card: { userId: string } | null, undo: () => Promise<boolean>, busy: boolean } }} props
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
      <Text variant="caption" muted accessibilityLiveRegion="polite">
        {t('simple.undo.failed')}
      </Text>
    );
  }
  if (!undo.card) return null;
  return (
    <View style={{ alignItems: 'center' }}>
      <Button
        variant="secondary"
        compact
        loading={undo.busy}
        title={`${t('simple.undo.label')} (${left})`}
        onPress={async () => {
          if (!(await undo.undo())) setFailed(true);
        }}
      />
    </View>
  );
}
