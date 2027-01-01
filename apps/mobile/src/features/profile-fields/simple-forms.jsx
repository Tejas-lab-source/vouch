// @ts-check
import { useProfileCatalog, useUpdateProfile } from '@vouch/features-core';
import { enumLabel, t } from '@vouch/i18n';
import { Button, Input, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { View } from 'react-native';
import { Choice } from '../../shared/ui/Choice.jsx';
import { GENDERS } from './forms.jsx';

/** @param {{ text: string }} props */
function Label({ text }) {
  const { space } = useTheme();
  return (
    <Text variant="label" style={{ marginBottom: space[2], marginTop: space[2] }}>
      {text}
    </Text>
  );
}

/** @param {{ error: unknown }} props */
function Failed({ error }) {
  const { colors } = useTheme();
  return error ? (
    <Text accessibilityRole="alert" color={colors.dangerText}>
      {t('common.error')}
    </Text>
  ) : null;
}

/**
 * Phase 33 (`onboarding.simple.v1`), step 1: first name (only when sign-up did not give one) and
 * gender, by tapping.
 * @param {{ profile: import('@vouch/features-core').OwnProfile, onSaved?: () => void }} props
 */
export function SimpleBasicsForm({ profile, onSaved }) {
  const update = useUpdateProfile();
  const askName = !profile.name;
  const [name, setName] = useState(profile.name ?? '');
  const [gender, setGender] = useState(/** @type {0 | 1 | 2 | null} */ (profile.gender));
  return (
    <View>
      {askName ? (
        <Input
          label={t('profile.name.label')}
          value={name}
          maxLength={50}
          autoComplete="given-name"
          onChangeText={setName}
        />
      ) : null}
      <Label text={t('profile.gender.label')} />
      <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {GENDERS.map(([code, key]) => (
          <Choice
            key={code}
            label={t(key)}
            selected={gender === code}
            onPress={() => setGender(code)}
          />
        ))}
      </View>
      <Failed error={update.error} />
      <Button
        title={t('common.continue')}
        loading={update.isPending}
        disabled={!name.trim() || gender === null}
        onPress={() =>
          gender !== null &&
          update.mutate(
            { ...(askName ? { name: name.trim() } : {}), gender },
            { onSuccess: () => onSaved?.() },
          )
        }
      />
    </View>
  );
}

/**
 * Step 2: who to meet and what you are looking for, on one screen and saved together.
 * @param {{ profile: import('@vouch/features-core').OwnProfile, onSaved?: () => void }} props
 */
export function SimpleMatchForm({ profile, onSaved }) {
  const catalog = useProfileCatalog();
  const update = useUpdateProfile();
  const [meet, setMeet] = useState(/** @type {(0 | 1 | 2)[]} */ ([...profile.interestedIn]));
  const [lookingFor, setLookingFor] = useState(
    /** @type {string | null} */ (profile.lookingFor ?? null),
  );
  const valid = meet.length > 0 && lookingFor !== null;
  return (
    <View>
      <Label text={t('simple.onboarding.match.meet')} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {GENDERS.map(([code, key]) => (
          <Choice
            key={code}
            kind="checkbox"
            label={t(key)}
            selected={meet.includes(code)}
            onPress={() =>
              setMeet(meet.includes(code) ? meet.filter((c) => c !== code) : [...meet, code])
            }
          />
        ))}
      </View>
      <Label text={t('simple.onboarding.match.lookingFor')} />
      <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {(catalog.data?.lookingFor ?? []).map((value) => (
          <Choice
            key={value}
            label={enumLabel('lookingFor', value)}
            selected={lookingFor === value}
            onPress={() => setLookingFor(value)}
          />
        ))}
      </View>
      <Failed error={update.error} />
      <Button
        title={t('common.continue')}
        loading={update.isPending}
        disabled={!valid}
        onPress={() =>
          valid &&
          update.mutate(
            {
              interestedIn: /** @type {any} */ (meet.toSorted()),
              lookingFor: /** @type {any} */ (lookingFor),
            },
            { onSuccess: () => onSaved?.() },
          )
        }
      />
    </View>
  );
}
