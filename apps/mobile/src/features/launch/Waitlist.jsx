// @ts-check
import { errorKey, useServices } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { View } from 'react-native';
import { Choice } from '../../shared/ui/Choice.jsx';

/**
 * Phase 33, Stage 6 (`launch.waitlist.v1`): after a college email is refused, leave that same
 * email for when the college opens. Tap only. Consent is needed; other news is a separate,
 * unticked box. The removal code is shown once.
 * @param {{ email: string }} props
 */
export function WaitlistPanel({ email }) {
  const { auth } = useServices();
  const { space, colors } = useTheme();
  const [consent, setConsent] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState(/** @type {string | null} */ (null));
  const [left, setLeft] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const box = {
    marginTop: space[4],
    padding: space[4],
    gap: space[2],
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
  };

  if (left) return <Text style={{ marginTop: space[3] }}>{t('simple.waitlist.left')}</Text>;
  if (code) {
    return (
      <View style={box} accessibilityLiveRegion="polite">
        <Text>{t('simple.waitlist.done')}</Text>
        <Text variant="caption" muted selectable>
          {t('simple.waitlist.code', { code })}
        </Text>
        <Button
          variant="ghost"
          loading={busy}
          title={t('simple.waitlist.leave')}
          onPress={async () => {
            setBusy(true);
            try {
              await auth.leaveWaitlist(email, code);
              setLeft(true);
            } catch (e) {
              setError(t(errorKey(e, 'email')));
            } finally {
              setBusy(false);
            }
          }}
        />
        {error ? <Text accessibilityRole="alert">{error}</Text> : null}
      </View>
    );
  }
  return (
    <View style={box}>
      <Text variant="label">{t('simple.waitlist.title')}</Text>
      <Text variant="caption" muted>
        {t('simple.waitlist.body')}
      </Text>
      <Choice
        kind="checkbox"
        wide
        label={t('simple.waitlist.consent')}
        selected={consent}
        onPress={() => setConsent(!consent)}
      />
      <Choice
        kind="checkbox"
        wide
        label={t('simple.waitlist.marketing')}
        selected={marketing}
        onPress={() => setMarketing(!marketing)}
      />
      <Button
        title={t('simple.waitlist.join')}
        disabled={!consent}
        loading={busy}
        onPress={async () => {
          setBusy(true);
          setError(null);
          try {
            setCode(await auth.joinWaitlist(email, { marketing }));
          } catch (e) {
            setError(t(errorKey(e, 'email')));
          } finally {
            setBusy(false);
          }
        }}
      />
      {error ? <Text accessibilityRole="alert">{error}</Text> : null}
    </View>
  );
}
