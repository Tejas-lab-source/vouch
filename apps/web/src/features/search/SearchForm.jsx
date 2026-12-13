// @ts-check
import { SEARCH_CLIENT_LIMITS, searchIsAllowed } from '@vouch/features-core';
import { catalogLabel, t } from '@vouch/i18n';
import { Button, Input } from '@vouch/ui-web';
import { useState } from 'react';

/** @param {{ id: string, label: string, value: string | number | undefined, options: Array<{ value: string | number, label: string }>, onChange: (value: string) => void }} props */
function Select({ id, label, value, options, onChange }) {
  return (
    <div className="v-field">
      <label className="v-field__label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        className="v-input"
        value={value ?? ''}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">{t('search.filters.any')}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * The search bar and the filters. The form is held here only and handed to `onSearch` on submit;
 * nothing is stored. The hint shows before any request when the form is not enough to search.
 * `initial` presets the form (Phase 26: the College Hub's People tab sets the college).
 * @param {{ filters: any, catalog: any, busy: boolean, onSearch: (form: import('@vouch/features-core').SearchForm) => void, initial?: Partial<import('@vouch/features-core').SearchForm> }} props
 */
export function SearchForm({ filters, catalog, busy, onSearch, initial }) {
  const [form, setForm] = useState(
    /** @type {import('@vouch/features-core').SearchForm} */ ({ ...initial }),
  );
  const [tried, setTried] = useState(false);
  const [open, setOpen] = useState(Boolean(initial?.collegeId));
  /** @param {Partial<import('@vouch/features-core').SearchForm>} patch */
  const set = (patch) => setForm({ ...form, ...patch });
  const allowed = searchIsAllowed(form);
  const interests = form.interests ?? [];
  const interestIds = (catalog?.interestGroups ?? []).flatMap((/** @type {any} */ g) =>
    g.interests.filter((/** @type {any} */ i) => !i.retired).map((/** @type {any} */ i) => i.id),
  );
  /** The chips of what is set, each removable. */
  const chips = /** @type {Array<{ key: string, label: string, clear: () => void }>} */ ([]);
  if (form.collegeId) {
    const college = filters?.colleges?.find((/** @type {any} */ c) => c.id === form.collegeId);
    chips.push({
      key: 'college',
      label: college?.shortName ?? college?.name ?? t('search.filters.college'),
      clear: () => set({ collegeId: undefined }),
    });
  }
  if (form.gradYear) {
    chips.push({
      key: 'year',
      label: t('search.batch', { year: form.gradYear }),
      clear: () => set({ gradYear: undefined }),
    });
  }
  if (form.course) {
    chips.push({
      key: 'course',
      label: catalogLabel('course', Number(form.course)),
      clear: () => set({ course: undefined }),
    });
  }
  if (form.ageMin || form.ageMax) {
    chips.push({
      key: 'age',
      label: `${form.ageMin || '…'}–${form.ageMax || '…'}`,
      clear: () => set({ ageMin: undefined, ageMax: undefined }),
    });
  }
  for (const id of interests) {
    chips.push({
      key: `i${id}`,
      label: catalogLabel('interest', id),
      clear: () => set({ interests: interests.filter((x) => x !== id) }),
    });
  }
  if (form.homeState) {
    chips.push({
      key: 'state',
      label: catalogLabel('state', form.homeState),
      clear: () => set({ homeState: undefined }),
    });
  }
  return (
    <form
      className="w-stack"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        if (allowed) onSearch(form);
      }}
    >
      <Input
        label={t('search.name.label')}
        hint={t('search.name.hint')}
        type="search"
        autoComplete="off"
        maxLength={50}
        value={form.name ?? ''}
        onChange={(event) => set({ name: event.target.value })}
      />
      <Button
        type="button"
        variant="secondary"
        aria-expanded={open}
        aria-controls="search-filters"
        onClick={() => setOpen(!open)}
      >
        {t('search.filters.title')}
      </Button>
      {open ? (
        <div id="search-filters" className="w-stack">
          <Select
            id="sf-college"
            label={t('search.filters.college')}
            value={form.collegeId}
            options={(filters?.colleges ?? []).map((/** @type {any} */ c) => ({
              value: c.id,
              label: c.shortName ?? c.name,
            }))}
            onChange={(v) => set({ collegeId: v || undefined })}
          />
          <Select
            id="sf-year"
            label={t('search.filters.year')}
            value={form.gradYear}
            options={(filters?.years ?? []).map((/** @type {number} */ y) => ({
              value: y,
              label: String(y),
            }))}
            onChange={(v) => set({ gradYear: v || undefined })}
          />
          <Select
            id="sf-course"
            label={t('search.filters.course')}
            value={form.course}
            options={(catalog?.courseGroups ?? [])
              .flatMap((/** @type {any} */ g) => g.courses)
              .map((/** @type {number} */ id) => ({
                value: id,
                label: catalogLabel('course', id),
              }))}
            onChange={(v) => set({ course: v || undefined })}
          />
          <div className="w-row">
            <Input
              label={t('search.filters.ageMin')}
              type="number"
              inputMode="numeric"
              min={18}
              max={99}
              value={form.ageMin ?? ''}
              onChange={(event) => set({ ageMin: event.target.value || undefined })}
            />
            <Input
              label={t('search.filters.ageMax')}
              type="number"
              inputMode="numeric"
              min={18}
              max={99}
              value={form.ageMax ?? ''}
              onChange={(event) => set({ ageMax: event.target.value || undefined })}
            />
          </div>
          <Select
            id="sf-state"
            label={t('search.filters.homeState')}
            value={form.homeState}
            options={(catalog?.states ?? []).map((/** @type {string} */ s) => ({
              value: s,
              label: catalogLabel('state', s),
            }))}
            onChange={(v) => set({ homeState: v || undefined })}
          />
          <fieldset className="w-fieldset">
            <legend className="v-field__label">
              {t('search.filters.interests', { max: SEARCH_CLIENT_LIMITS.interestsMax })}
            </legend>
            <div className="w-chips">
              {interestIds.map((/** @type {number} */ id) => {
                const on = interests.includes(id);
                return (
                  <button
                    key={id}
                    type="button"
                    className="v-chip w-chip-toggle"
                    aria-pressed={on}
                    disabled={!on && interests.length >= SEARCH_CLIENT_LIMITS.interestsMax}
                    onClick={() =>
                      set({
                        interests: on ? interests.filter((x) => x !== id) : [...interests, id],
                      })
                    }
                  >
                    {catalogLabel('interest', id)}
                  </button>
                );
              })}
            </div>
          </fieldset>
        </div>
      ) : null}
      {chips.length > 0 ? (
        <div className="w-chips" role="group" aria-label={t('search.filters.selected')}>
          {chips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              className="v-chip w-chip-toggle"
              aria-label={t('search.filters.remove', { filter: chip.label })}
              onClick={chip.clear}
            >
              {chip.label} ×
            </button>
          ))}
          <button
            type="button"
            className="v-chip w-chip-toggle"
            onClick={() => setForm({ name: form.name })}
          >
            {t('search.filters.clear')}
          </button>
        </div>
      ) : null}
      {tried && !allowed ? (
        <p className="v-field__error" role="alert">
          {t('search.hint.minimum')}
        </p>
      ) : null}
      <Button type="submit" block loading={busy}>
        {t('search.submit')}
      </Button>
    </form>
  );
}
