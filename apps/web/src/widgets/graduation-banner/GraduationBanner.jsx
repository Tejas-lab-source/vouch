// @ts-check
import { isEmail, isOtp } from '@vouch/domain';
import {
  errorKey,
  gradYearChoices,
  graduationNotice,
  useGraduation,
  useMyProfile,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Input, OtpInput } from '@vouch/ui-web';
import { useId, useState } from 'react';

/**
 * Graduation (Phase 15A, ADR 0038), shown above matches and chats: asks older accounts for
 * their graduation year, and lets a student whose year is ending (or ended) confirm with a
 * college-email code. Nothing is hidden while the year is only missing.
 */
export function GraduationBanner() {
  const profile = useMyProfile();
  const notice = graduationNotice(profile.data);
  if (!notice) return null;
  return (
    <section className="w-notice" aria-live="polite">
      <p>{t(notice)}</p>
      {notice === 'graduation.needsYear' ? <YearForm /> : <ReverifyForm />}
    </section>
  );
}

/** @param {{ value: number, onChange: (year: number) => void, label: string }} props */
function YearSelect({ value, onChange, label }) {
  const id = useId();
  return (
    <div className="v-field">
      <label className="v-field__label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        className="v-input"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {gradYearChoices().map((year) => (
          <option key={year} value={year}>
            {year}
          </option>
        ))}
      </select>
    </div>
  );
}

function YearForm() {
  const { setYear } = useGraduation();
  const [year, setYearValue] = useState(() => gradYearChoices().at(1) ?? new Date().getFullYear());
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setYear.mutate(year);
      }}
    >
      <YearSelect value={year} onChange={setYearValue} label={t('graduation.year')} />
      {setYear.isError ? (
        <p className="v-field__error" role="alert">
          {t(errorKey(setYear.error))}
        </p>
      ) : null}
      <Button type="submit" loading={setYear.isPending}>
        {t('graduation.saveYear')}
      </Button>
    </form>
  );
}

function ReverifyForm() {
  const { sendCode, confirm } = useGraduation();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [year, setYear] = useState(() => gradYearChoices().at(1) ?? new Date().getFullYear());
  const [error, setError] = useState(/** @type {string | null} */ (null));
  if (confirm.isSuccess) return <p role="status">{t('graduation.done')}</p>;
  if (!sendCode.isSuccess) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!isEmail(email)) return setError(t('auth.email.invalid'));
          setError(null);
          sendCode.mutate(email.trim(), { onError: (err) => setError(t(errorKey(err, 'email'))) });
        }}
      >
        <Input
          label={t('graduation.email')}
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={error}
        />
        <Button type="submit" loading={sendCode.isPending}>
          {t('graduation.sendCode')}
        </Button>
      </form>
    );
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!isOtp(code)) return setError(t('auth.code.invalid'));
        setError(null);
        confirm.mutate(
          { email: email.trim(), code, gradYear: year },
          { onError: (err) => setError(t(errorKey(err))) },
        );
      }}
    >
      <OtpInput label={t('graduation.code')} value={code} onChange={setCode} error={error} />
      <YearSelect value={year} onChange={setYear} label={t('graduation.newYear')} />
      <Button type="submit" loading={confirm.isPending}>
        {t('graduation.confirm')}
      </Button>
    </form>
  );
}
