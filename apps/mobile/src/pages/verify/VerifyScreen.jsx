// @ts-check
import { isOtp } from '@vouch/domain';
import {
  errorKey,
  faceSignupDone,
  faceSignupSteps,
  isActivating,
  nextVerificationStep,
  safeReturnTo,
  useVerification,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Input, OtpInput, Skeleton, Text, icons, useTheme } from '@vouch/ui-native';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { FaceCheck } from '../../features/face-check/FaceCheck.jsx';
import { GRIEVANCE_EMAIL } from '../../shared/config/index.js';
import { ScreenHeader } from '../../shared/ui/ScreenHeader.jsx';

/**
 * Path 2 (Phase 15A, ADR 0032) on the phone: phone, reference photo, a short live face check,
 * the ID's front and back, then review. The server's status decides the step.
 */
export function VerifyScreen() {
  const { space } = useTheme();
  const v = useVerification();
  const router = useRouter();
  const params = useLocalSearchParams();
  // Where to go after the check (for example Settings → Privacy); never an outside address.
  const returnTo = safeReturnTo(
    Array.isArray(params.returnTo) ? params.returnTo[0] : params.returnTo,
  );
  // Phase 30: `?upgrade=1` is a face-verified member adding a student ID (a fresh live check,
  // then the ID). A face sign-up stops after the live check.
  const upgrade = (Array.isArray(params.upgrade) ? params.upgrade[0] : params.upgrade) === '1';
  const step = nextVerificationStep(v.status.data, { upgrade });
  const faceSignup = v.status.data?.accountCheck !== undefined;
  // Phase 31 (ADR 0144): a face sign-up continues the sign-up's count (one step fewer without
  // the phone step); it never shows the phone step.
  const faceSteps = faceSignupSteps(v.status.data);
  const faceIndex = /** @type {readonly string[]} */ (faceSteps).indexOf(step);
  // A face sign-up that is now active enters the app (onboarding next), with fresh queries.
  const enter = faceSignupDone(v.status.data, { upgrade });
  useEffect(() => {
    if (!enter) return;
    void v.enterApp().then(() => router.replace(/** @type {any} */ (returnTo ?? '/')));
  }, [enter]);
  return (
    <ScrollView contentContainerStyle={{ padding: space[4], gap: space[4] }}>
      <ScreenHeader title={t(faceSignup && !upgrade ? 'face.verify.title' : 'verify.title')} />
      {faceSignup && !upgrade && faceIndex >= 0 ? (
        <Text muted>{t('verify.progress', { n: faceIndex + 1, total: faceSteps.length })}</Text>
      ) : null}
      {step === 'loading' ? <Skeleton height={44} /> : null}
      {step === 'phone' ? <PhoneStep v={v} /> : null}
      {step === 'reference' ? <ReferenceStep v={v} /> : null}
      {step === 'face' || step === 'rejected' ? (
        <View style={{ gap: space[2] }}>
          {step === 'rejected' ? (
            <Text accessibilityRole="alert">{t('verify.rejected')}</Text>
          ) : null}
          <Text variant="h2">{t('verify.face.title')}</Text>
          <FaceCheck
            start={() => v.startFace.mutateAsync()}
            finish={(input) => v.finishFace.mutateAsync(input)}
            webLink={() => v.webLink.mutateAsync()}
            onPassed={() => {
              if (returnTo) router.replace(/** @type {any} */ (returnTo));
            }}
          />
        </View>
      ) : null}
      {step === 'id' ? <IdStep v={v} /> : null}
      {step === 'waiting' ? (
        <Text accessibilityRole="alert">
          {t(
            upgrade
              ? 'student.idWaiting'
              : !faceSignup
                ? 'verify.waiting'
                : isActivating(v.status.data)
                  ? 'face.verify.activating'
                  : 'face.verify.held',
          )}
          {faceSignup && !upgrade && !isActivating(v.status.data)
            ? ` ${t('face.verify.help', { email: GRIEVANCE_EMAIL })}`
            : ''}
        </Text>
      ) : null}
      {step === 'done' ? (
        <Text accessibilityRole="alert">{t(enter ? 'face.verify.done' : 'verify.done')}</Text>
      ) : null}
      {returnTo ? (
        <Button
          variant="secondary"
          title={t('privacy.verifyBack')}
          onPress={() => router.replace(/** @type {any} */ (returnTo))}
        />
      ) : null}
    </ScrollView>
  );
}

/** @param {{ v: ReturnType<typeof useVerification> }} props */
function PhoneStep({ v }) {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const sent = v.sendPhoneCode.isSuccess;
  const onError = (/** @type {unknown} */ err) => setError(t(errorKey(err, 'face')));
  return (
    <View>
      <Text variant="h2">{t('verify.phone.title')}</Text>
      <Input
        label={t('verify.phone.label')}
        keyboardType="phone-pad"
        autoComplete="tel"
        value={phone}
        onChangeText={setPhone}
        editable={!sent}
        error={sent ? null : error}
      />
      {sent ? (
        <OtpInput label={t('verify.phone.code')} value={code} onChange={setCode} error={error} />
      ) : null}
      <Button
        title={sent ? t('common.continue') : t('verify.phone.send')}
        loading={v.sendPhoneCode.isPending || v.confirmPhone.isPending}
        onPress={() => {
          setError(null);
          if (!sent) v.sendPhoneCode.mutate(phone, { onError });
          else if (!isOtp(code)) setError(t('auth.code.invalid'));
          else v.confirmPhone.mutate({ phone, code }, { onError });
        }}
      />
    </View>
  );
}

/**
 * Picks one image and returns the picker's asset. Upload fix (ADR 0146): the verification hook
 * shrinks it to 2048 px and re-encodes it as JPEG on the device (`photoIo.prepare`, which also
 * reads iPhone HEIC photos), then sends it to the API.
 * @returns {Promise<{ uri: string, width: number, height: number } | null>}
 */
async function pickImage() {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    exif: false,
    quality: 0.9,
  });
  return (result.canceled ? null : result.assets.at(0)) ?? null;
}

/** @param {{ v: ReturnType<typeof useVerification> }} props */
function ReferenceStep({ v }) {
  return (
    <View>
      <Text variant="h2">{t('verify.reference.title')}</Text>
      <Text muted>{t('verify.reference.hint')}</Text>
      {v.uploadReference.isError ? (
        <Text accessibilityRole="alert">{t(errorKey(v.uploadReference.error))}</Text>
      ) : null}
      <Button
        title={t('verify.reference.label')}
        loading={v.uploadReference.isPending}
        onPress={() =>
          void pickImage().then((file) => {
            if (file) v.uploadReference.mutate(file);
          })
        }
      />
    </View>
  );
}

/** @param {{ v: ReturnType<typeof useVerification> }} props */
function IdStep({ v }) {
  const [front, setFront] = useState(/** @type {any} */ (null));
  const [back, setBack] = useState(/** @type {any} */ (null));
  return (
    <View>
      <Text variant="h2">{t('verify.id.title')}</Text>
      <Text muted>{t('verify.id.hint')}</Text>
      <Button
        title={t('verify.id.front')}
        icon={front ? icons.confirm : undefined}
        variant="secondary"
        onPress={() => void pickImage().then((f) => f && setFront(f))}
      />
      <Button
        title={t('verify.id.back')}
        icon={back ? icons.confirm : undefined}
        variant="secondary"
        onPress={() => void pickImage().then((f) => f && setBack(f))}
      />
      {v.uploadId.isError ? (
        <Text accessibilityRole="alert">{t(errorKey(v.uploadId.error))}</Text>
      ) : null}
      <Button
        title={t('verify.id.submit')}
        disabled={!front || !back}
        loading={v.uploadId.isPending}
        onPress={() => v.uploadId.mutate({ front, back })}
      />
    </View>
  );
}
