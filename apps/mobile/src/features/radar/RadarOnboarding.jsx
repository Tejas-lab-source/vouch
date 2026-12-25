// @ts-check
import { radarErrorKind, useRadarOnboarding } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Card, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { View } from 'react-native';
import { locationPermission, readDevicePosition } from '../../shared/lib/position.js';
import { Choice } from '../../shared/ui/Choice.jsx';
import { useRadarBackground } from './useRadarBackground.js';

/** @typedef {'matches_only' | 'all_students'} Pick */

/**
 * First use of Radar, in the owner's order: what it is → an explicit visibility choice (nothing
 * preselected) → foreground location permission → skippable "mark where you live as a private
 * zone" → consent recorded, choice saved, zone marked, Radar turned ON (Phase 29: presence, up
 * to 12 hours; the consent text is `2026-12-radar-draft-2`, ADR 0137).
 * @param {{ consentVersion: string, permissionDenied?: boolean }} props
 */
export function RadarOnboarding({ consentVersion, permissionDenied = false }) {
  const { space } = useTheme();
  const [step, setStep] = useState(
    /** @type {'intro' | 'visibility' | 'permission' | 'zone' | 'agree'} */ ('intro'),
  );
  const [visibility, setVisibility] = useState(/** @type {Pick | null} */ (null));
  const [permission, setPermission] = useState(
    /** @type {'idle' | 'asking' | 'denied' | 'error'} */ (permissionDenied ? 'denied' : 'idle'),
  );
  const [markZone, setMarkZone] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const finish = useRadarOnboarding();
  const background = useRadarBackground(undefined);

  async function askPermission() {
    setPermission('asking');
    try {
      await readDevicePosition();
      setPermission('idle');
      setStep('zone');
    } catch (error) {
      const denied =
        radarErrorKind(error) === 'denied' || (await locationPermission()) === 'denied';
      setPermission(denied ? 'denied' : 'error');
    }
  }

  async function agree() {
    if (!visibility) return;
    setBusy(true);
    setFailed(false);
    try {
      await finish({
        consentVersion,
        visibility,
        markZone,
        readPosition: readDevicePosition,
        presence: true,
      });
      // Phase 29: Radar is on; offer to keep it on while Vouch is closed.
      void background.askForBackground();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <View style={{ gap: space[3] }}>
        {step === 'intro' ? (
          <>
            <Text variant="h1">{t('radar.title')}</Text>
            <Text>{t('radar.intro.lead')}</Text>
            {[
              t('radar.intro.optIn'),
              t('radar.intro.minute'),
              t('radar.intro.snapped'),
              t('radar.intro.autoOff'),
              t('radar.intro.noMap'),
              t('radar.intro.deleted'),
              t('radar.intro.zones'),
              t('radar.intro.withdraw'),
            ].map((line) => (
              <Text key={line}>• {line}</Text>
            ))}
            <Text muted>{t('radar.consent.draft')}</Text>
            <Button block title={t('radar.intro.continue')} onPress={() => setStep('visibility')} />
          </>
        ) : null}
        {step === 'visibility' ? (
          <>
            <Text variant="h2">{t('radar.visibility.title')}</Text>
            <Text muted>{t('radar.visibility.hint')}</Text>
            <Choice
              wide
              label={`${t('radar.visibility.matches')}. ${t('radar.visibility.matchesHint')}`}
              selected={visibility === 'matches_only'}
              onPress={() => setVisibility('matches_only')}
            />
            <Choice
              wide
              label={`${t('radar.visibility.all')}. ${t('radar.visibility.allHint')}`}
              selected={visibility === 'all_students'}
              onPress={() => setVisibility('all_students')}
            />
            <Button
              block
              disabled={!visibility}
              title={t('radar.intro.continue')}
              onPress={() => setStep('permission')}
            />
          </>
        ) : null}
        {step === 'permission' ? (
          <>
            <Text variant="h2">{t('radar.permission.title')}</Text>
            <Text>{t('radar.permission.body')}</Text>
            {permission === 'denied' ? (
              <Text accessibilityRole="alert">
                {t('radar.permission.denied')} {t('radar.permission.help')}
              </Text>
            ) : null}
            {permission === 'error' ? (
              <Text accessibilityRole="alert">{t('radar.permission.unavailable')}</Text>
            ) : null}
            <Button
              block
              loading={permission === 'asking'}
              title={
                permission === 'idle' ? t('radar.permission.allow') : t('radar.permission.retry')
              }
              onPress={() => void askPermission()}
            />
          </>
        ) : null}
        {step === 'zone' ? (
          <>
            <Text variant="h2">{t('radar.zone.title')}</Text>
            <Text>{t('radar.zone.body')}</Text>
            <Button
              block
              title={t('radar.zone.mark')}
              onPress={() => {
                setMarkZone(true);
                setStep('agree');
              }}
            />
            <Button
              block
              variant="secondary"
              title={t('radar.zone.skip')}
              onPress={() => {
                setMarkZone(false);
                setStep('agree');
              }}
            />
          </>
        ) : null}
        {step === 'agree' ? (
          <>
            <Text variant="h2">{t('radar.title')}</Text>
            <Choice
              wide
              kind="checkbox"
              label={t('radar.consent.agree')}
              selected={agreed}
              onPress={() => setAgreed(!agreed)}
            />
            <Text muted>{t('radar.consent.draft')}</Text>
            {failed ? <Text accessibilityRole="alert">{t('radar.state.error')}</Text> : null}
            <Button
              block
              disabled={!agreed}
              loading={busy}
              title={t('radar.consent.start')}
              onPress={() => void agree()}
            />
          </>
        ) : null}
      </View>
    </Card>
  );
}
