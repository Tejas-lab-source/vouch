// @ts-check
import { SEARCH_CLIENT_LIMITS, searchIsAllowed } from '@vouch/features-core';
import { catalogLabel, t } from '@vouch/i18n';
import { Button, Input, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { View } from 'react-native';
import { Choice } from '../../shared/ui/Choice.jsx';

/** A pick-one list: the chosen option again clears it. @param {{ label: string, value: string | number | undefined, options: Array<{ value: string | number, label: string }>, onChange: (value: string | number | undefined) => void }} props */
function Pick({ label, value, options, onChange }) {
  return (
    <View accessibilityRole="radiogroup">
      <Text variant="label">{label}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {options.map((o) => (
          <Choice
            key={o.value}
            label={o.label}
            selected={value === o.value}
            onPress={() => onChange(value === o.value ? undefined : o.value)}
          />
        ))}
      </View>
    </View>
  );
}

/**
 * The search bar and the filters. The form is held here only and handed to `onSearch` on submit;
 * nothing is stored. The hint shows before any request when the form is not enough to search.
 * `initial` seeds the form (the College Hub's People tab opens Search preset to my college).
 * @param {{ filters: any, catalog: any, busy: boolean, onSearch: (form: import('@vouch/features-core').SearchForm) => void, initial?: import('@vouch/features-core').SearchForm }} props
 */
export function SearchForm({ filters, catalog, busy, onSearch, initial = {} }) {
  const { space } = useTheme();
  const [form, setForm] = useState(
    /** @type {import('@vouch/features-core').SearchForm} */ (initial),
  );
  const [tried, setTried] = useState(false);
  const [open, setOpen] = useState(Boolean(initial.collegeId));
  /** @param {Partial<import('@vouch/features-core').SearchForm>} patch */
  const set = (patch) => setForm({ ...form, ...patch });
  const allowed = searchIsAllowed(form);
  const interests = form.interests ?? [];
  const interestIds = (catalog?.interestGroups ?? []).flatMap((/** @type {any} */ g) =>
    g.interests.filter((/** @type {any} */ i) => !i.retired).map((/** @type {any} */ i) => i.id),
  );
  /** @type {Array<{ key: string, label: string, clear: () => void }>} */
  const chips = [];
  if (form.collegeId) {
    const c = filters?.colleges?.find((/** @type {any} */ x) => x.id === form.collegeId);
    chips.push({
      key: 'college',
      label: c?.shortName ?? c?.name ?? t('search.filters.college'),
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
    <View style={{ gap: space[3] }} accessibilityRole="search">
      <Input
        label={t('search.name.label')}
        hint={t('search.name.hint')}
        value={form.name ?? ''}
        maxLength={50}
        autoComplete="off"
        autoCorrect={false}
        returnKeyType="search"
        onChangeText={(name) => set({ name })}
        onSubmitEditing={() => {
          setTried(true);
          if (allowed) onSearch(form);
        }}
      />
      <Button
        variant="secondary"
        title={t('search.filters.title')}
        onPress={() => setOpen(!open)}
      />
      {open ? (
        <View style={{ gap: space[3] }}>
          <Pick
            label={t('search.filters.college')}
            value={form.collegeId}
            options={(filters?.colleges ?? []).map((/** @type {any} */ c) => ({
              value: c.id,
              label: c.shortName ?? c.name,
            }))}
            onChange={(v) => set({ collegeId: /** @type {string | undefined} */ (v) })}
          />
          <Pick
            label={t('search.filters.year')}
            value={form.gradYear}
            options={(filters?.years ?? []).map((/** @type {number} */ y) => ({
              value: y,
              label: String(y),
            }))}
            onChange={(v) => set({ gradYear: /** @type {number | undefined} */ (v) })}
          />
          <Pick
            label={t('search.filters.course')}
            value={form.course}
            options={(catalog?.courseGroups ?? [])
              .flatMap((/** @type {any} */ g) => g.courses)
              .map((/** @type {number} */ id) => ({
                value: id,
                label: catalogLabel('course', id),
              }))}
            onChange={(v) => set({ course: /** @type {number | undefined} */ (v) })}
          />
          <View style={{ flexDirection: 'row', gap: space[2] }}>
            <View style={{ flex: 1 }}>
              <Input
                label={t('search.filters.ageMin')}
                keyboardType="number-pad"
                maxLength={2}
                value={String(form.ageMin ?? '')}
                onChangeText={(v) => set({ ageMin: v || undefined })}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Input
                label={t('search.filters.ageMax')}
                keyboardType="number-pad"
                maxLength={2}
                value={String(form.ageMax ?? '')}
                onChangeText={(v) => set({ ageMax: v || undefined })}
              />
            </View>
          </View>
          <Pick
            label={t('search.filters.homeState')}
            value={form.homeState}
            options={(catalog?.states ?? []).map((/** @type {string} */ s) => ({
              value: s,
              label: catalogLabel('state', s),
            }))}
            onChange={(v) => set({ homeState: /** @type {string | undefined} */ (v) })}
          />
          <View>
            <Text variant="label">
              {t('search.filters.interests', { max: SEARCH_CLIENT_LIMITS.interestsMax })}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {interestIds.map((/** @type {number} */ id) => {
                const on = interests.includes(id);
                return (
                  <Choice
                    key={id}
                    kind="checkbox"
                    label={catalogLabel('interest', id)}
                    selected={on}
                    onPress={() => {
                      if (!on && interests.length >= SEARCH_CLIENT_LIMITS.interestsMax) return;
                      set({
                        interests: on ? interests.filter((x) => x !== id) : [...interests, id],
                      });
                    }}
                  />
                );
              })}
            </View>
          </View>
        </View>
      ) : null}
      {chips.length > 0 ? (
        <View
          style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}
          accessibilityLabel={t('search.filters.selected')}
        >
          {chips.map((chip) => (
            <Choice
              key={chip.key}
              kind="checkbox"
              selected
              label={t('search.filters.remove', { filter: chip.label })}
              onPress={chip.clear}
            />
          ))}
          <Button
            variant="ghost"
            title={t('search.filters.clear')}
            onPress={() => setForm({ name: form.name })}
          />
        </View>
      ) : null}
      {tried && !allowed ? <Text accessibilityRole="alert">{t('search.hint.minimum')}</Text> : null}
      <Button
        title={t('search.submit')}
        loading={busy}
        onPress={() => {
          setTried(true);
          if (allowed) onSearch(form);
        }}
      />
    </View>
  );
}
