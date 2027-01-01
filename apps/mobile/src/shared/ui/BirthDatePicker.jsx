// @ts-check
import { t } from '@vouch/i18n';
import { Sheet, Text, useTheme } from '@vouch/ui-native';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

/** Oldest and youngest birth years offered (the server still checks 18+). */
const YEARS_BACK = { from: 17, to: 60 };
const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

/** @param {number} year @param {number} month */
const daysIn = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();
/** @param {number} n */
const pad = (n) => String(n).padStart(2, '0');

/**
 * Phase 33: the birth date by tapping day, month and year (no typing, no native picker
 * dependency). Gives an ISO date (YYYY-MM-DD) once all three are chosen, else ''.
 * @param {{ label: string, hint?: string, value: string, onChange: (iso: string) => void, error?: string | null }} props
 */
export function BirthDatePicker({ label, hint, value, onChange, error }) {
  const { space } = useTheme();
  const [y, m, d] = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.split('-').map(Number) : [0, 0, 0];
  const [parts, setParts] = useState({ year: y || 0, month: m || 0, day: d || 0 });
  const thisYear = new Date().getUTCFullYear();
  const years = [];
  for (let year = thisYear - YEARS_BACK.from; year >= thisYear - YEARS_BACK.to; year -= 1) {
    years.push(year);
  }
  const maxDay = parts.year && parts.month ? daysIn(parts.year, parts.month) : 31;
  const days = Array.from({ length: maxDay }, (_, i) => i + 1);

  /** @param {Partial<typeof parts>} change */
  const set = (change) => {
    const next = { ...parts, ...change };
    if (next.year && next.month && next.day > daysIn(next.year, next.month)) next.day = 0;
    setParts(next);
    onChange(
      next.year && next.month && next.day ? `${next.year}-${pad(next.month)}-${pad(next.day)}` : '',
    );
  };

  return (
    <View style={{ marginBottom: space[4] }} accessibilityLabel={label}>
      <Text style={{ marginBottom: space[2] }}>{label}</Text>
      <View style={{ flexDirection: 'row', gap: space[2] }}>
        <Choice
          label={t('signup.birth.day')}
          value={parts.day ? String(parts.day) : null}
          options={days.map((n) => ({ value: n, text: String(n) }))}
          onPick={(day) => set({ day })}
        />
        <Choice
          label={t('signup.birth.month')}
          value={parts.month ? monthName(parts.month) : null}
          options={MONTHS.map((n) => ({ value: n, text: monthName(n) }))}
          onPick={(month) => set({ month })}
        />
        <Choice
          label={t('signup.birth.year')}
          value={parts.year ? String(parts.year) : null}
          options={years.map((n) => ({ value: n, text: String(n) }))}
          onPick={(year) => set({ year })}
        />
      </View>
      {hint ? <Text muted>{hint}</Text> : null}
      {error ? <Text accessibilityRole="alert">{error}</Text> : null}
    </View>
  );
}

/** @param {number} month */
function monthName(month) {
  return new Date(Date.UTC(2000, month - 1, 1)).toLocaleString(undefined, {
    month: 'short',
    timeZone: 'UTC',
  });
}

/**
 * One tap-to-choose box that opens a sheet of options.
 * @param {{ label: string, value: string | null, options: Array<{ value: number, text: string }>, onPick: (value: number) => void }} props
 */
function Choice({ label, value, options, onPick }) {
  const { colors, space, radius, minTouchTarget } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value ?? t('signup.birth.choose')}`}
        onPress={() => setOpen(true)}
        style={{
          flex: 1,
          minHeight: minTouchTarget,
          justifyContent: 'center',
          paddingHorizontal: space[3],
          borderRadius: radius.input,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surface,
        }}
      >
        <Text muted={!value}>{value ?? label}</Text>
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        <ScrollView style={{ maxHeight: 360 }}>
          {options.map((option) => (
            <Pressable
              key={option.value}
              accessibilityRole="button"
              accessibilityLabel={option.text}
              onPress={() => {
                onPick(option.value);
                setOpen(false);
              }}
              style={{ minHeight: minTouchTarget, justifyContent: 'center' }}
            >
              <Text>{option.text}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </Sheet>
    </>
  );
}
