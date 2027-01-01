// @ts-check
import { errorKey, openFaceCheckOnWeb, runNativeFaceCheck } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Text, useTheme } from '@vouch/ui-native';
import * as Linking from 'expo-linking';
import { useState } from 'react';
import { View } from 'react-native';
import { loadFaceLiveness } from '../../../modules/face-liveness/src/index.js';

/**
 * "A short live face check" on the phone (Phase 15A, ADR 0032). The native module runs AWS's
 * check and the server reads the result. If the module is missing (Expo Go, an older build) or
 * fails, the app offers "Finish your face check on the web": a single-use 15-minute link for
 * this account and one attempt. Sign-up is never blocked by the native module
 * (`runNativeFaceCheck`, tested in features-core).
 * @param {{
 *   start: () => Promise<{ faceCheckId: string, sessionId: string, provider: 'dev' | 'rekognition', credentials: any }>,
 *   finish: (input: { id: string, simulate?: 'pass' | 'spoof' | 'other_face' }) => Promise<{ status: 'passed' | 'failed', attemptsLeftToday: number }>,
 *   webLink: () => Promise<{ url: string }>,
 *   onPassed?: () => void,
 * }} props
 */
export function FaceCheck({ start, finish, webLink, onPassed }) {
  const { space } = useTheme();
  const [nativeModule] = useState(() => loadFaceLiveness());
  const [message, setMessage] = useState(/** @type {string | null} */ (null));
  const [fallback, setFallback] = useState(nativeModule === null);
  const [devCheck, setDevCheck] = useState(/** @type {any} */ (null));
  const [busy, setBusy] = useState(false);

  /** @param {() => Promise<void>} fn */
  const guard = async (fn) => {
    setBusy(true);
    setMessage(null);
    try {
      await fn();
    } catch (e) {
      setMessage(t(errorKey(e, 'face')));
    } finally {
      setBusy(false);
    }
  };

  const begin = () =>
    guard(async () => {
      const outcome = await runNativeFaceCheck({ start, finish, nativeModule });
      if (outcome.kind === 'dev') setDevCheck(outcome.started);
      else if (outcome.kind === 'fallback') {
        setFallback(true);
        // Phase 30: a camera problem gets plain help; anything else the generic message.
        if (outcome.reason === 'error') setMessage(t(outcome.help ?? 'verify.face.error'));
      } else if (outcome.kind === 'passed') onPassed?.();
      else if (outcome.kind === 'failed') {
        setMessage(t('verify.face.failed', { left: outcome.attemptsLeftToday }));
      }
    });

  /** @param {'pass' | 'spoof'} simulate */
  const simulateDev = (simulate) =>
    guard(async () => {
      const result = await finish({ id: devCheck.faceCheckId, simulate });
      setDevCheck(null);
      if (result.status !== 'passed') {
        setMessage(t('verify.face.failed', { left: result.attemptsLeftToday }));
      } else onPassed?.();
    });

  const web = () =>
    guard(async () => {
      await openFaceCheckOnWeb({ webLink, openUrl: Linking.openURL });
      setMessage(t('verify.face.webSent'));
    });

  return (
    <View style={{ gap: space[3] }}>
      <Text muted>{t('verify.face.body')}</Text>
      <Text muted>{t('face.camera.light')}</Text>
      {message ? <Text accessibilityRole="alert">{message}</Text> : null}
      {devCheck ? (
        <>
          <Text muted>{t('verify.face.dev')}</Text>
          <Button
            title={t('verify.face.devPass')}
            loading={busy}
            onPress={() => void simulateDev('pass')}
          />
          <Button
            title={t('verify.face.devSpoof')}
            variant="ghost"
            onPress={() => void simulateDev('spoof')}
          />
        </>
      ) : (
        <>
          {!fallback ? (
            <Button title={t('verify.face.start')} loading={busy} onPress={() => void begin()} />
          ) : null}
          <Button
            title={t('verify.face.web')}
            variant={fallback ? 'primary' : 'ghost'}
            loading={busy && fallback}
            onPress={() => void web()}
          />
        </>
      )}
    </View>
  );
}
