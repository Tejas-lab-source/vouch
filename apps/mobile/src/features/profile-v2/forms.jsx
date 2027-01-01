// @ts-check
import {
  dealbreakerChoices,
  profileErrorKey,
  promptItems,
  toggleId,
  useProfileCatalog,
  useFlags,
  useSavePrompts,
  useUpdateProfile,
} from '@vouch/features-core';
import { catalogLabel, enumLabel, promptAnswers, t } from '@vouch/i18n';
import { Button, Input, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { View } from 'react-native';
import { Choice } from '../../shared/ui/Choice.jsx';

/**
 * The Profile v2 editors on mobile (Phase 16, ADR 0049 to 0053), the same as on the web. The
 * server is the authority; these checks only save a round trip.
 * @typedef {{ profile: import('@vouch/features-core').OwnProfile, onSaved?: () => void, submitLabel?: string }} FormProps
 */

/** @param {{ text: string, hint?: string }} props */
function Label({ text, hint }) {
  const { space } = useTheme();
  return (
    <View style={{ marginBottom: space[2] }}>
      <Text variant="label">{text}</Text>
      {hint ? (
        <Text variant="caption" muted>
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

/** @param {{ error: unknown }} props */
function Failed({ error }) {
  const { colors } = useTheme();
  const key = profileErrorKey(error);
  return key ? (
    <Text accessibilityRole="alert" color={colors.dangerText}>
      {t(key)}
    </Text>
  ) : null;
}

/** One answer from a list, tapping the chosen one again clears it when `clearable`. @param {{ label: string, hint?: string, options: readonly (string | number)[], value: string | number | null | undefined, text: (v: any) => string, onChange: (v: string | number | null) => void, clearable?: boolean, wide?: boolean }} props */
function Pills({ label, hint, options, value, text, onChange, clearable = false, wide = false }) {
  return (
    <View accessibilityRole="radiogroup" style={{ marginBottom: 12 }}>
      <Label text={label} hint={hint} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {options.map((option) => (
          <Choice
            key={option}
            wide={wide}
            label={text(option)}
            selected={value === option}
            onPress={() => onChange(clearable && value === option ? null : option)}
          />
        ))}
      </View>
    </View>
  );
}

/** What the person is looking for (required). @param {FormProps} props */
export function LookingForForm({ profile, onSaved, submitLabel = t('common.continue') }) {
  const catalog = useProfileCatalog();
  const update = useUpdateProfile();
  const [value, setValue] = useState(profile.lookingFor ?? null);
  return (
    <View>
      <Pills
        label={t('profile.lookingFor.label')}
        wide
        options={catalog.data?.lookingFor ?? []}
        value={value}
        text={(v) => enumLabel('lookingFor', v)}
        onChange={(v) => setValue(/** @type {string | null} */ (v))}
      />
      <Failed error={update.error} />
      <Button
        title={submitLabel}
        loading={update.isPending}
        disabled={!value}
        onPress={() =>
          value &&
          update.mutate(
            { lookingFor: /** @type {any} */ (value) },
            { onSuccess: () => onSaved?.() },
          )
        }
      />
    </View>
  );
}

/** Phase 33: fill-in-the-blank bio starters. @type {readonly import('@vouch/i18n').MessageKey[]} */
const BIO_STARTERS = [
  'simple.bio.starter.one',
  'simple.bio.starter.two',
  'simple.bio.starter.three',
  'simple.bio.starter.four',
  'simple.bio.starter.five',
];

/** The bio, 30 to 500 characters (required). @param {FormProps} props */
export function BioForm({ profile, onSaved, submitLabel = t('common.continue') }) {
  const update = useUpdateProfile();
  const [bio, setBio] = useState(profile.bio ?? '');
  // Phase 33 (`onboarding.simple.v1`): optional (empty is fine), with fill-in-the-blank starters.
  const simple = useFlags()['onboarding.simple.v1'] === true;
  const length = bio.trim().length;
  const valid = (length >= 30 && length <= 500) || (simple && length === 0);
  const count =
    simple && length === 0
      ? t('simple.optional')
      : length < 30
        ? t('profile.bio.tooShort')
        : t('profile.bio.counter', { n: length });
  return (
    <View>
      {simple ? (
        <>
          <Label text={t('simple.bio.starters')} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {BIO_STARTERS.map((key) => (
              <Choice
                key={key}
                label={`${t(key).trim()}…`}
                selected={false}
                kind="checkbox"
                onPress={() => setBio(t(key))}
              />
            ))}
          </View>
        </>
      ) : null}
      <Input
        label={t('profile.bio.label')}
        hint={`${t('profile.bio.hint')} ${count}`}
        value={bio}
        maxLength={500}
        multiline
        onChangeText={setBio}
      />
      <Failed error={update.error} />
      <Button
        title={submitLabel}
        loading={update.isPending}
        disabled={!valid}
        onPress={() =>
          update.mutate({ bio: length === 0 ? null : bio.trim() }, { onSuccess: () => onSaved?.() })
        }
      />
    </View>
  );
}

/** Interests: grouped chips, 3 to 10 (required). @param {FormProps} props */
export function InterestsForm({ profile, onSaved, submitLabel = t('common.continue') }) {
  const catalog = useProfileCatalog();
  const update = useUpdateProfile();
  const [chosen, setChosen] = useState(/** @type {number[]} */ (profile.interests ?? []));
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const pill = (/** @type {number} */ id) => (
    <Choice
      key={id}
      kind="checkbox"
      label={catalogLabel('interest', id)}
      selected={chosen.includes(id)}
      onPress={() => setChosen(toggleId(chosen, id, 10))}
    />
  );
  return (
    <View>
      <Label text={t('profile.interests.label')} hint={t('profile.interests.hint')} />
      <Input label={t('profile.interests.search')} value={query} onChangeText={setQuery} />
      <Text variant="caption" muted accessibilityLiveRegion="polite">
        {t('profile.interests.counter', { n: chosen.length })}
      </Text>
      {chosen.length > 0 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 }}>
          {chosen.map(pill)}
        </View>
      ) : null}
      {(catalog.data?.interestGroups ?? []).map((group) => {
        const shown = group.interests.filter(
          (i) =>
            !i.retired &&
            !chosen.includes(i.id) &&
            (!needle || catalogLabel('interest', i.id).toLowerCase().includes(needle)),
        );
        return shown.length === 0 ? null : (
          <View key={group.id} style={{ marginTop: 12 }}>
            <Text variant="label" muted>
              {catalogLabel('interestGroup', group.key)}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 6 }}>
              {shown.map((i) => pill(i.id))}
            </View>
          </View>
        );
      })}
      <Failed error={update.error} />
      <Button
        title={submitLabel}
        loading={update.isPending}
        disabled={chosen.length < 3}
        onPress={() => update.mutate({ interests: chosen }, { onSuccess: () => onSaved?.() })}
      />
    </View>
  );
}

/** Prompts: 1 to 3 answers, reorderable (at least one required). @param {FormProps} props */
export function PromptsForm({ profile, onSaved, submitLabel = t('common.continue') }) {
  // Phase 33 (`onboarding.simple.v1`): tap an answer, or write your own.
  const simple = useFlags()['onboarding.simple.v1'] === true;
  const catalog = useProfileCatalog();
  const save = useSavePrompts();
  const [items, setItems] = useState(() => promptItems(profile).map((i) => ({ ...i })));
  const [picking, setPicking] = useState(/** @type {number | null} */ (null));
  const ids = catalog.data?.promptIds ?? [];
  const used = new Set(items.map((i) => i.promptId));
  const valid =
    items.length >= 1 &&
    items.every((i) => i.answer.trim().length >= 10 && i.answer.trim().length <= 200);
  /** @param {number} at @param {number} to */
  const move = (at, to) => {
    const next = [...items];
    const [moved] = next.splice(at, 1);
    if (moved) next.splice(to, 0, moved);
    setItems(next);
  };
  return (
    <View>
      <Label text={t('profile.prompts.label')} hint={t('profile.prompts.hint')} />
      {items.map((item, at) => (
        <View key={item.promptId} style={{ marginBottom: 16 }}>
          <Text variant="label">{catalogLabel('prompt', item.promptId)}</Text>
          {picking === at ? (
            <Pills
              label={t('profile.prompts.pick')}
              wide
              options={ids.filter((id) => id === item.promptId || !used.has(id))}
              value={item.promptId}
              text={(id) => catalogLabel('prompt', Number(id))}
              onChange={(id) => {
                setItems(items.map((x, i) => (i === at ? { ...x, promptId: Number(id) } : x)));
                setPicking(null);
              }}
            />
          ) : (
            <Button
              variant="ghost"
              compact
              title={t('profile.prompts.pick')}
              onPress={() => setPicking(at)}
            />
          )}
          <Input
            label={t('profile.prompts.answer')}
            hint={t('profile.prompts.counter', { n: item.answer.trim().length })}
            value={item.answer}
            maxLength={200}
            multiline
            onChangeText={(answer) =>
              setItems(items.map((x, i) => (i === at ? { ...x, answer } : x)))
            }
          />
          {simple ? (
            <>
              <Label text={t('simple.prompts.tapAnswer')} />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                {promptAnswers(item.promptId).map((answer) => (
                  <Choice
                    key={answer}
                    label={answer}
                    selected={item.answer === answer}
                    onPress={() => setItems(items.map((x, i) => (i === at ? { ...x, answer } : x)))}
                  />
                ))}
              </View>
            </>
          ) : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            <Button
              variant="ghost"
              compact
              title={t('profile.prompts.up')}
              disabled={at === 0}
              onPress={() => move(at, at - 1)}
            />
            <Button
              variant="ghost"
              compact
              title={t('profile.prompts.down')}
              disabled={at === items.length - 1}
              onPress={() => move(at, at + 1)}
            />
            <Button
              variant="ghost"
              compact
              title={t('profile.prompts.remove')}
              onPress={() => setItems(items.filter((_, i) => i !== at))}
            />
          </View>
        </View>
      ))}
      {items.length < 3 ? (
        <Button
          variant="secondary"
          title={t('profile.prompts.add')}
          onPress={() => {
            const free = ids.find((id) => !used.has(id));
            if (free !== undefined) setItems([...items, { promptId: free, answer: '' }]);
          }}
        />
      ) : null}
      {items.length === 0 ? (
        <Text variant="caption" muted>
          {t('profile.prompts.need')}
        </Text>
      ) : null}
      <Failed error={save.error} />
      <Button
        title={submitLabel}
        loading={save.isPending}
        disabled={!valid}
        onPress={() =>
          save.mutate(
            items.map((i) => ({ promptId: i.promptId, answer: i.answer.trim() })),
            { onSuccess: () => onSaved?.() },
          )
        }
      />
    </View>
  );
}

/** Lifestyle, languages, home state, height and course (all optional). @param {FormProps} props */
export function LifestyleForm({ profile, onSaved, submitLabel = t('common.continue') }) {
  const catalog = useProfileCatalog();
  const update = useUpdateProfile();
  const [v, setV] = useState({
    drinking: profile.drinking ?? null,
    smoking: profile.smoking ?? null,
    workout: profile.workout ?? null,
    diet: profile.diet ?? null,
    homeState: profile.homeState ?? null,
    course: profile.course ?? null,
    heightCm: profile.heightCm ? String(profile.heightCm) : '',
  });
  const [languages, setLanguages] = useState(/** @type {number[]} */ (profile.languages ?? []));
  const c = catalog.data;
  const height = v.heightCm === '' ? null : Number(v.heightCm);
  const heightOk = height === null || (Number.isInteger(height) && height >= 130 && height <= 220);
  /** @param {'drinking' | 'smoking' | 'workout' | 'diet'} key */
  const pick = (key) => (
    <Pills
      label={t(`profile.${key}.label`)}
      clearable
      options={/** @type {string[]} */ (new Map(Object.entries(c ?? {})).get(key) ?? [])}
      value={new Map(Object.entries(v)).get(key)}
      text={(o) => enumLabel(key, o)}
      onChange={(x) => setV(Object.assign({}, v, Object.fromEntries([[key, x]])))}
    />
  );
  return (
    <View>
      {pick('drinking')}
      {pick('smoking')}
      {pick('workout')}
      {pick('diet')}
      <Label text={t('profile.languages.label')} hint={t('profile.languages.hint')} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {(c?.languageIds ?? []).map((id) => (
          <Choice
            key={id}
            kind="checkbox"
            label={catalogLabel('language', id)}
            selected={languages.includes(id)}
            onPress={() => setLanguages(toggleId(languages, id, 5))}
          />
        ))}
      </View>
      <Pills
        label={t('profile.homeState.label')}
        clearable
        options={c?.states ?? []}
        value={v.homeState}
        text={(o) => catalogLabel('state', o)}
        onChange={(x) => setV({ ...v, homeState: /** @type {string | null} */ (x) })}
      />
      <Input
        label={t('profile.height.label')}
        keyboardType="number-pad"
        value={v.heightCm}
        error={heightOk ? null : t('common.error')}
        onChangeText={(x) => setV({ ...v, heightCm: x })}
      />
      <Pills
        label={t('profile.course.label')}
        clearable
        options={(c?.courseGroups ?? []).flatMap((g) => g.courses)}
        value={v.course}
        text={(o) => catalogLabel('course', Number(o))}
        onChange={(x) => setV({ ...v, course: x === null ? null : Number(x) })}
      />
      <Failed error={update.error} />
      <Button
        title={submitLabel}
        loading={update.isPending}
        disabled={!heightOk}
        onPress={() =>
          update.mutate(
            /** @type {any} */ ({
              drinking: v.drinking,
              smoking: v.smoking,
              workout: v.workout,
              diet: v.diet,
              languages,
              homeState: v.homeState,
              heightCm: height,
              course: v.course,
            }),
            { onSuccess: () => onSaved?.() },
          )
        }
      />
    </View>
  );
}

/** Relationship style and who can see it (optional). @param {FormProps} props */
export function RelationshipStyleForm({ profile, onSaved, submitLabel = t('common.continue') }) {
  const catalog = useProfileCatalog();
  const update = useUpdateProfile();
  const [style, setStyle] = useState(profile.relationshipStyle ?? null);
  const [visibility, setVisibility] = useState(profile.relationshipStyleVisibility ?? null);
  const valid = style === null || visibility !== null;
  return (
    <View>
      <Pills
        label={t('profile.style.label')}
        hint={t('profile.style.hint')}
        wide
        clearable
        options={catalog.data?.relationshipStyles ?? []}
        value={style}
        text={(o) => enumLabel('relationshipStyle', o)}
        onChange={(x) => {
          setStyle(/** @type {string | null} */ (x));
          if (x === null) setVisibility(null);
        }}
      />
      {style ? (
        <Pills
          label={t('profile.style.visibility')}
          wide
          options={catalog.data?.styleVisibility ?? []}
          value={visibility}
          text={(o) => enumLabel('styleVisibility', o)}
          onChange={(x) => setVisibility(/** @type {any} */ (x))}
        />
      ) : null}
      <Failed error={update.error} />
      <Button
        title={submitLabel}
        loading={update.isPending}
        disabled={!valid}
        onPress={() =>
          update.mutate(
            /** @type {any} */ ({
              relationshipStyle: style,
              relationshipStyleVisibility: style === null ? null : visibility,
            }),
            { onSuccess: () => onSaved?.() },
          )
        }
      />
    </View>
  );
}

/** Dealbreakers, only for answered fields, at most 3 (optional). @param {FormProps} props */
export function DealbreakersForm({ profile, onSaved, submitLabel = t('common.continue') }) {
  const update = useUpdateProfile();
  const choices = dealbreakerChoices(profile);
  const [chosen, setChosen] = useState(
    /** @type {string[]} */ ((profile.dealbreakers ?? []).filter((f) => choices.includes(f))),
  );
  return (
    <View>
      <Label text={t('profile.dealbreakers.label')} hint={t('profile.dealbreakers.hint')} />
      {choices.length === 0 ? <Text>{t('profile.dealbreakers.none')}</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {choices.map((field) => (
          <Choice
            key={field}
            kind="checkbox"
            wide
            label={enumLabel('dealbreakerFields', field)}
            selected={chosen.includes(field)}
            onPress={() =>
              setChosen(
                chosen.includes(field)
                  ? chosen.filter((f) => f !== field)
                  : chosen.length >= 3
                    ? chosen
                    : [...chosen, field],
              )
            }
          />
        ))}
      </View>
      {choices.includes('diet') ? (
        <Text variant="caption" muted>
          {t('profile.dealbreakers.diet')}
        </Text>
      ) : null}
      <Failed error={update.error} />
      <Button
        title={submitLabel}
        loading={update.isPending}
        onPress={() =>
          update.mutate(
            { dealbreakers: /** @type {any} */ (chosen) },
            { onSuccess: () => onSaved?.() },
          )
        }
      />
    </View>
  );
}
