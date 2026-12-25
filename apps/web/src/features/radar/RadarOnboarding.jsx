// @ts-check
import { useRadarOnboarding, radarErrorKind } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Card, Toast } from '@vouch/ui-web';
import { useId, useState } from 'react';
import { locationPermission, readBrowserPosition } from '../../shared/lib/position.js';

/** @typedef {'matches_only' | 'all_students'} Choice */

/**
 * First use of Radar (Phase 18, ADR 0070), in the order the owner set: what it is, an explicit
 * visibility choice (nothing preselected), the location permission (foreground only), a
 * skippable "mark where you live as a private zone", and then consent is recorded, the choice
 * saved, the zone marked and Radar turned ON (Phase 29: presence; on the web it works only
 * while the tab is open, D10; consent text `2026-12-radar-draft-2`, ADR 0137).
 * @param {{ consentVersion: string, initialVisibility?: Choice | null, permissionDenied?: boolean }} props
 */
export function RadarOnboarding({
  consentVersion,
  initialVisibility = null,
  permissionDenied = false,
}) {
  const [step, setStep] = useState(
    /** @type {'intro' | 'visibility' | 'permission' | 'zone' | 'agree'} */ ('intro'),
  );
  const [visibility, setVisibility] = useState(/** @type {Choice | null} */ (initialVisibility));
  const [permission, setPermission] = useState(
    /** @type {'idle' | 'asking' | 'denied' | 'error' | 'insecure'} */ (
      permissionDenied ? 'denied' : 'idle'
    ),
  );
  const [markZone, setMarkZone] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [failed, setFailed] = useState(false);
  const [zoneFailed, setZoneFailed] = useState(false);
  const finish = useRadarOnboarding();
  const [busy, setBusy] = useState(false);
  const legend = useId();

  async function askPermission() {
    setPermission('asking');
    try {
      await readBrowserPosition();
      setPermission('idle');
      setStep('zone');
    } catch (error) {
      const kind = radarErrorKind(error);
      setPermission(kind === 'denied' ? 'denied' : kind === 'insecure' ? 'insecure' : 'error');
      if ((await locationPermission()) === 'denied') setPermission('denied');
    }
  }

  async function agree() {
    if (!visibility) return;
    setBusy(true);
    setFailed(false);
    try {
      const result = await finish({
        consentVersion,
        visibility,
        markZone,
        readPosition: readBrowserPosition,
        presence: true,
      });
      setZoneFailed(result.zone === 'failed');
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card as="section" aria-labelledby="radar-onb">
      {step === 'intro' ? (
        <div className="w-stack">
          <h1 id="radar-onb" className="w-title">
            {t('radar.title')}
          </h1>
          <p>{t('radar.intro.lead')}</p>
          <ul className="w-bullets">
            <li>{t('radar.intro.optIn')}</li>
            <li>{t('radar.intro.minuteWeb')}</li>
            <li>{t('radar.intro.snapped')}</li>
            <li>{t('radar.intro.autoOff')}</li>
            <li>{t('radar.intro.noMap')}</li>
            <li>{t('radar.intro.deleted')}</li>
            <li>{t('radar.intro.zones')}</li>
            <li>{t('radar.intro.withdraw')}</li>
          </ul>
          <p className="w-muted">{t('radar.consent.draft')}</p>
          <Button block onClick={() => setStep('visibility')}>
            {t('radar.intro.continue')}
          </Button>
        </div>
      ) : null}

      {step === 'visibility' ? (
        <fieldset className="w-fieldset w-stack" aria-labelledby={legend}>
          <legend id={legend} className="w-subtitle">
            {t('radar.visibility.title')}
          </legend>
          <p className="w-muted">{t('radar.visibility.hint')}</p>
          {
            /** @type {const} */ ([
              ['matches_only', 'radar.visibility.matches', 'radar.visibility.matchesHint'],
              ['all_students', 'radar.visibility.all', 'radar.visibility.allHint'],
            ]).map(([value, label, hint]) => (
              <label key={value} className="w-check w-check--block">
                <input
                  type="radio"
                  name="radar-visibility"
                  value={value}
                  checked={visibility === value}
                  onChange={() => setVisibility(value)}
                />
                <span>
                  {t(label)}
                  <br />
                  <small className="w-muted">{t(hint)}</small>
                </span>
              </label>
            ))
          }
          <Button block disabled={!visibility} onClick={() => setStep('permission')}>
            {t('radar.intro.continue')}
          </Button>
        </fieldset>
      ) : null}

      {step === 'permission' ? (
        <div className="w-stack">
          <h2 className="w-subtitle">{t('radar.permission.title')}</h2>
          <p>{t('radar.permission.body')}</p>
          {permission === 'denied' ? (
            <p role="alert">
              {t('radar.permission.denied')} {t('radar.permission.help')}
            </p>
          ) : null}
          {permission === 'insecure' ? <p role="alert">{t('radar.permission.insecure')}</p> : null}
          {permission === 'error' ? <p role="alert">{t('radar.permission.unavailable')}</p> : null}
          <Button block loading={permission === 'asking'} onClick={() => void askPermission()}>
            {permission === 'idle' ? t('radar.permission.allow') : t('radar.permission.retry')}
          </Button>
        </div>
      ) : null}

      {step === 'zone' ? (
        <div className="w-stack">
          <h2 className="w-subtitle">{t('radar.zone.title')}</h2>
          <p>{t('radar.zone.body')}</p>
          <Button
            block
            onClick={() => {
              setMarkZone(true);
              setStep('agree');
            }}
          >
            {t('radar.zone.mark')}
          </Button>
          <Button
            block
            variant="secondary"
            onClick={() => {
              setMarkZone(false);
              setStep('agree');
            }}
          >
            {t('radar.zone.skip')}
          </Button>
        </div>
      ) : null}

      {step === 'agree' ? (
        <div className="w-stack">
          <h2 className="w-subtitle">{t('radar.title')}</h2>
          <label className="w-check">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            {t('radar.consent.agree')}
          </label>
          <p className="w-muted">{t('radar.consent.draft')}</p>
          {failed ? <Toast tone="error" message={t('radar.state.error')} /> : null}
          {zoneFailed ? <Toast tone="info" message={t('radar.permission.unavailable')} /> : null}
          <Button block disabled={!agreed} loading={busy} onClick={() => void agree()}>
            {t('radar.consent.start')}
          </Button>
        </div>
      ) : null}
    </Card>
  );
}
