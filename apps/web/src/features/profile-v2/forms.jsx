// @ts-check
import {
  dealbreakerChoices,
  profileErrorKey,
  promptItems,
  toggleId,
  useProfileCatalog,
  useSavePrompts,
  useFlags,
  useUpdateProfile,
} from '@vouch/features-core';
import { catalogLabel, enumLabel, promptAnswers, t } from '@vouch/i18n';
import { Button, Input } from '@vouch/ui-web';
import { useId, useMemo, useState } from 'react';

/**
 * The Profile v2 editors (Phase 16, ADR 0049 to 0053), used by onboarding and the profile
 * screen. Each saves through the profile API and calls `onSaved`. The server is the authority:
 * these checks only save a round trip.
 * @typedef {{ profile: import('@vouch/features-core').OwnProfile, onSaved?: () => void, submitLabel?: string }} FormProps
 */

/** @param {{ error: unknown }} props */
function ErrorLine({ error }) {
  const key = profileErrorKey(error);
  return key ? (
    <p className="v-field__error" role="alert">
      {t(key)}
    </p>
  ) : null;
}

/** A group of radio cards. @param {{ legend: string, name: string, hint?: string, options: readonly string[], value: string | null, label: (v: string) => string, onChange: (v: string) => void }} props */
function RadioGroup({ legend, name, hint, options, value, label, onChange }) {
  const id = useId();
  return (
    <fieldset className="w-fieldset" aria-labelledby={id}>
      <legend id={id} className="v-field__label">
        {legend}
      </legend>
      {hint ? <p className="v-field__hint">{hint}</p> : null}
      {options.map((option) => (
        <label key={option} className="w-check">
          <input
            type="radio"
            name={name}
            value={option}
            checked={value === option}
            onChange={() => onChange(option)}
          />
          {label(option)}
        </label>
      ))}
    </fieldset>
  );
}

/** A select with a "not answered" choice. @param {{ label: string, value: string | number | null | undefined, options: readonly (string | number)[], text: (v: any) => string, onChange: (v: string | null) => void }} props */
function Choice({ label, value, options, text, onChange }) {
  const id = useId();
  return (
    <div className="v-field">
      <label className="v-field__label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        className="v-input"
        value={value ?? ''}
        onChange={(event) => onChange(event.target.value || null)}
      >
        <option value="">{t('profile.optional.none')}</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {text(option)}
          </option>
        ))}
      </select>
    </div>
  );
}

/** What the person is looking for (required). @param {FormProps} props */
export function LookingForForm({ profile, onSaved, submitLabel = t('common.continue') }) {
  const catalog = useProfileCatalog();
  const update = useUpdateProfile();
  const [value, setValue] = useState(profile.lookingFor ?? null);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (value)
          update.mutate(
            { lookingFor: /** @type {any} */ (value) },
            { onSuccess: () => onSaved?.() },
          );
      }}
    >
      <RadioGroup
        legend={t('profile.lookingFor.label')}
        name="lookingFor"
        options={catalog.data?.lookingFor ?? []}
        value={value}
        label={(v) => enumLabel('lookingFor', v)}
        onChange={setValue}
      />
      <ErrorLine error={update.error} />
      <Button type="submit" block loading={update.isPending} disabled={!value}>
        {submitLabel}
      </Button>
    </form>
  );
}

/** The bio, 30 to 500 characters (required). @param {FormProps} props */
export function BioForm({ profile, onSaved, submitLabel = t('common.continue') }) {
  const update = useUpdateProfile();
  const [bio, setBio] = useState(profile.bio ?? '');
  const id = useId();
  // Phase 33 (`onboarding.simple.v1`): the bio is optional (empty is fine) and starters help.
  const simple = useFlags()['onboarding.simple.v1'] === true;
  const length = bio.trim().length;
  const valid = (length >= 30 && length <= 500) || (simple && length === 0);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (valid) {
          update.mutate(
            { bio: length === 0 ? null : bio.trim() },
            { onSuccess: () => onSaved?.() },
          );
        }
      }}
    >
      {simple ? <BioStarters onPick={(text) => setBio(text)} /> : null}
      <div className="v-field">
        <label className="v-field__label" htmlFor={id}>
          {t('profile.bio.label')}
        </label>
        <textarea
          id={id}
          className="v-input w-textarea"
          maxLength={500}
          rows={5}
          value={bio}
          aria-describedby={`${id}-hint ${id}-count`}
          onChange={(event) => setBio(event.target.value)}
        />
        <p id={`${id}-hint`} className="v-field__hint">
          {t('profile.bio.hint')}
        </p>
        <p id={`${id}-count`} className="v-field__hint" role="status">
          {simple && length === 0
            ? t('simple.optional')
            : length < 30
              ? t('profile.bio.tooShort')
              : t('profile.bio.counter', { n: length })}
        </p>
      </div>
      <ErrorLine error={update.error} />
      {update.isSuccess && !onSaved ? <p role="status">{t('profile.saved')}</p> : null}
      <Button type="submit" block loading={update.isPending} disabled={!valid}>
        {submitLabel}
      </Button>
    </form>
  );
}

/** @type {readonly import('@vouch/i18n').MessageKey[]} */
const BIO_STARTERS = [
  'simple.bio.starter.one',
  'simple.bio.starter.two',
  'simple.bio.starter.three',
  'simple.bio.starter.four',
  'simple.bio.starter.five',
];

/**
 * Phase 33: fill-in-the-blank bio starters. Tapping one puts the start of a sentence in the
 * box; the person finishes it in their own words.
 * @param {{ onPick: (text: string) => void }} props
 */
function BioStarters({ onPick }) {
  return (
    <div className="v-field">
      <p className="v-field__hint">{t('simple.bio.starters')}</p>
      <div className="w-tapchips">
        {BIO_STARTERS.map((key) => (
          <button key={key} type="button" className="w-tapchip" onClick={() => onPick(t(key))}>
            {t(key).trim()}…
          </button>
        ))}
      </div>
    </div>
  );
}

/** Interests: search, grouped chips, 3 to 10 (required). @param {FormProps} props */
export function InterestsForm({ profile, onSaved, submitLabel = t('common.continue') }) {
  const catalog = useProfileCatalog();
  const update = useUpdateProfile();
  const [chosen, setChosen] = useState(/** @type {number[]} */ (profile.interests ?? []));
  const [query, setQuery] = useState('');
  const groups = catalog.data?.interestGroups ?? [];
  const needle = query.trim().toLowerCase();
  const matches = (/** @type {number} */ id) =>
    !needle || catalogLabel('interest', id).toLowerCase().includes(needle);
  const visible = useMemo(
    () =>
      groups
        .map((g) => ({
          ...g,
          interests: g.interests.filter(
            (i) => !i.retired && !chosen.includes(i.id) && matches(i.id),
          ),
        }))
        .filter((g) => g.interests.length > 0),
    [groups, chosen, needle],
  );
  const chip = (/** @type {number} */ id) => (
    <button
      key={id}
      type="button"
      className="v-chip w-chip-toggle"
      aria-pressed={chosen.includes(id)}
      onClick={() => setChosen(toggleId(chosen, id, 10))}
    >
      {catalogLabel('interest', id)}
    </button>
  );
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (chosen.length >= 3)
          update.mutate({ interests: chosen }, { onSuccess: () => onSaved?.() });
      }}
    >
      <p className="v-field__hint">{t('profile.interests.hint')}</p>
      <Input
        label={t('profile.interests.search')}
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <p role="status" className="v-field__hint">
        {t('profile.interests.counter', { n: chosen.length })}
      </p>
      {chosen.length > 0 ? <div className="w-chips">{chosen.map(chip)}</div> : null}
      {visible.map((group) => (
        <section key={group.id} aria-label={catalogLabel('interestGroup', group.key)}>
          <h2 className="w-subtitle">{catalogLabel('interestGroup', group.key)}</h2>
          <div className="w-chips">{group.interests.map((i) => chip(i.id))}</div>
        </section>
      ))}
      {visible.length === 0 && needle ? <p>{t('profile.interests.none')}</p> : null}
      <ErrorLine error={update.error} />
      <Button type="submit" block loading={update.isPending} disabled={chosen.length < 3}>
        {submitLabel}
      </Button>
    </form>
  );
}

/** Prompts: 1 to 3 answers, reorderable (at least one required). @param {FormProps} props */
export function PromptsForm({ profile, onSaved, submitLabel = t('common.continue') }) {
  const catalog = useProfileCatalog();
  const save = useSavePrompts();
  const [items, setItems] = useState(() => promptItems(profile).map((i) => ({ ...i })));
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
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (valid) {
          save.mutate(
            items.map((i) => ({ promptId: i.promptId, answer: i.answer.trim() })),
            { onSuccess: () => onSaved?.() },
          );
        }
      }}
    >
      <p className="v-field__hint">{t('profile.prompts.hint')}</p>
      {items.map((item, at) => (
        <PromptCard
          key={item.promptId}
          item={item}
          ids={ids.filter((id) => id === item.promptId || !used.has(id))}
          first={at === 0}
          last={at === items.length - 1}
          onChange={(next) => setItems(items.map((x, i) => (i === at ? next : x)))}
          onMove={(by) => move(at, at + by)}
          onRemove={() => setItems(items.filter((_, i) => i !== at))}
        />
      ))}
      {items.length < 3 ? (
        <Button
          variant="secondary"
          type="button"
          onClick={() => {
            const free = ids.find((id) => !used.has(id));
            if (free !== undefined) setItems([...items, { promptId: free, answer: '' }]);
          }}
        >
          {t('profile.prompts.add')}
        </Button>
      ) : null}
      {items.length === 0 ? <p className="v-field__hint">{t('profile.prompts.need')}</p> : null}
      <ErrorLine error={save.error} />
      <Button type="submit" block loading={save.isPending} disabled={!valid}>
        {submitLabel}
      </Button>
    </form>
  );
}

/** @param {{ item: { promptId: number, answer: string }, ids: number[], first: boolean, last: boolean, onChange: (i: { promptId: number, answer: string }) => void, onMove: (by: -1 | 1) => void, onRemove: () => void }} props */
function PromptCard({ item, ids, first, last, onChange, onMove, onRemove }) {
  const id = useId();
  // Phase 33 (`onboarding.simple.v1`): tap an answer, or keep typing your own.
  const simple = useFlags()['onboarding.simple.v1'] === true;
  return (
    <div className="w-prompt">
      <div className="v-field">
        <label className="v-field__label" htmlFor={`${id}-q`}>
          {t('profile.prompts.pick')}
        </label>
        <select
          id={`${id}-q`}
          className="v-input"
          value={item.promptId}
          onChange={(event) => onChange({ ...item, promptId: Number(event.target.value) })}
        >
          {ids.map((p) => (
            <option key={p} value={p}>
              {catalogLabel('prompt', p)}
            </option>
          ))}
        </select>
      </div>
      <div className="v-field">
        <label className="v-field__label" htmlFor={`${id}-a`}>
          {t('profile.prompts.answer')}
        </label>
        <textarea
          id={`${id}-a`}
          className="v-input w-textarea"
          rows={3}
          maxLength={200}
          value={item.answer}
          onChange={(event) => onChange({ ...item, answer: event.target.value })}
        />
        <p className="v-field__hint">
          {t('profile.prompts.counter', { n: item.answer.trim().length })}
        </p>
      </div>
      {simple ? (
        <div className="v-field">
          <p className="v-field__hint">{t('simple.prompts.tapAnswer')}</p>
          <div className="w-tapchips">
            {promptAnswers(item.promptId).map((answer) => (
              <button
                key={answer}
                type="button"
                className="w-tapchip"
                aria-pressed={item.answer === answer}
                onClick={() => onChange({ ...item, answer })}
              >
                {answer}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <div className="w-row">
        <Button variant="ghost" type="button" disabled={first} onClick={() => onMove(-1)}>
          {t('profile.prompts.up')}
        </Button>
        <Button variant="ghost" type="button" disabled={last} onClick={() => onMove(1)}>
          {t('profile.prompts.down')}
        </Button>
        <Button variant="ghost" type="button" onClick={onRemove}>
          {t('profile.prompts.remove')}
        </Button>
      </div>
    </div>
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
    course: profile.course === null || profile.course === undefined ? null : String(profile.course),
    heightCm: profile.heightCm ? String(profile.heightCm) : '',
  });
  const [languages, setLanguages] = useState(/** @type {number[]} */ (profile.languages ?? []));
  const c = catalog.data;
  const height = v.heightCm === '' ? null : Number(v.heightCm);
  const heightOk = height === null || (Number.isInteger(height) && height >= 130 && height <= 220);
  /** @param {'drinking' | 'smoking' | 'workout' | 'diet'} key */
  const pick = (key) => (
    <Choice
      label={t(`profile.${key}.label`)}
      value={/** @type {string | null} */ (new Map(Object.entries(v)).get(key))}
      options={/** @type {string[]} */ (new Map(Object.entries(c ?? {})).get(key) ?? [])}
      text={(o) => enumLabel(key, o)}
      onChange={(x) => setV(Object.assign({}, v, Object.fromEntries([[key, x]])))}
    />
  );
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!heightOk) return;
        update.mutate(
          /** @type {any} */ ({
            drinking: v.drinking,
            smoking: v.smoking,
            workout: v.workout,
            diet: v.diet,
            languages,
            homeState: v.homeState,
            heightCm: height,
            course: v.course === null ? null : Number(v.course),
          }),
          { onSuccess: () => onSaved?.() },
        );
      }}
    >
      {pick('drinking')}
      {pick('smoking')}
      {pick('workout')}
      {pick('diet')}
      <fieldset className="w-fieldset">
        <legend className="v-field__label">{t('profile.languages.label')}</legend>
        <p className="v-field__hint">{t('profile.languages.hint')}</p>
        <div className="w-chips">
          {(c?.languageIds ?? []).map((id) => (
            <button
              key={id}
              type="button"
              className="v-chip w-chip-toggle"
              aria-pressed={languages.includes(id)}
              onClick={() => setLanguages(toggleId(languages, id, 5))}
            >
              {catalogLabel('language', id)}
            </button>
          ))}
        </div>
      </fieldset>
      <Choice
        label={t('profile.homeState.label')}
        value={v.homeState}
        options={c?.states ?? []}
        text={(o) => catalogLabel('state', o)}
        onChange={(x) => setV({ ...v, homeState: x })}
      />
      <Input
        label={t('profile.height.label')}
        type="number"
        inputMode="numeric"
        min={130}
        max={220}
        value={v.heightCm}
        error={heightOk ? null : t('common.error')}
        onChange={(event) => setV({ ...v, heightCm: event.target.value })}
      />
      <Choice
        label={t('profile.course.label')}
        value={v.course}
        options={(c?.courseGroups ?? []).flatMap((g) => g.courses)}
        text={(o) => catalogLabel('course', o)}
        onChange={(x) => setV({ ...v, course: x })}
      />
      <ErrorLine error={update.error} />
      <Button type="submit" block loading={update.isPending} disabled={!heightOk}>
        {submitLabel}
      </Button>
    </form>
  );
}

/** Relationship style and who can see it (optional). @param {FormProps} props */
export function RelationshipStyleForm({ profile, onSaved, submitLabel = t('common.continue') }) {
  const catalog = useProfileCatalog();
  const update = useUpdateProfile();
  const [style, setStyle] = useState(profile.relationshipStyle ?? null);
  const [visibility, setVisibility] = useState(profile.relationshipStyleVisibility ?? null);
  const valid = style === null ? true : visibility !== null;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!valid) return;
        update.mutate(
          /** @type {any} */ ({
            relationshipStyle: style,
            relationshipStyleVisibility: style === null ? null : visibility,
          }),
          { onSuccess: () => onSaved?.() },
        );
      }}
    >
      <RadioGroup
        legend={t('profile.style.label')}
        name="relationshipStyle"
        hint={t('profile.style.hint')}
        options={catalog.data?.relationshipStyles ?? []}
        value={style}
        label={(o) => enumLabel('relationshipStyle', o)}
        onChange={setStyle}
      />
      {style ? (
        <RadioGroup
          legend={t('profile.style.visibility')}
          name="relationshipStyleVisibility"
          options={catalog.data?.styleVisibility ?? []}
          value={visibility}
          label={(o) => enumLabel('styleVisibility', o)}
          onChange={(o) => setVisibility(/** @type {any} */ (o))}
        />
      ) : null}
      {style ? (
        <Button
          variant="ghost"
          type="button"
          onClick={() => {
            setStyle(null);
            setVisibility(null);
          }}
        >
          {t('profile.style.remove')}
        </Button>
      ) : null}
      <ErrorLine error={update.error} />
      <Button type="submit" block loading={update.isPending} disabled={!valid}>
        {submitLabel}
      </Button>
    </form>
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
    <form
      onSubmit={(event) => {
        event.preventDefault();
        update.mutate(
          { dealbreakers: /** @type {any} */ (chosen) },
          { onSuccess: () => onSaved?.() },
        );
      }}
    >
      <p className="v-field__hint">{t('profile.dealbreakers.hint')}</p>
      {choices.length === 0 ? <p>{t('profile.dealbreakers.none')}</p> : null}
      {choices.map((field) => (
        <label key={field} className="w-check">
          <input
            type="checkbox"
            checked={chosen.includes(field)}
            onChange={(event) =>
              setChosen(
                event.target.checked
                  ? chosen.length >= 3
                    ? chosen
                    : [...chosen, field]
                  : chosen.filter((f) => f !== field),
              )
            }
          />
          {enumLabel('dealbreakerFields', field)}
        </label>
      ))}
      {choices.includes('diet') ? (
        <p className="v-field__hint">{t('profile.dealbreakers.diet')}</p>
      ) : null}
      <ErrorLine error={update.error} />
      <Button type="submit" block loading={update.isPending}>
        {submitLabel}
      </Button>
    </form>
  );
}
