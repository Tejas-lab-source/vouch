// @ts-check
import {
  stateCodeKey,
  completionRows,
  useMarkActivationSeen,
  useMyProfile,
} from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, BadgeCheck, Icon, Illustration, Modal } from '@vouch/ui-web';
import { useNavigate } from 'react-router';

/**
 * Where each server action code opens on the web (ADR 0117). Unknown codes open the profile.
 * @type {Map<string, string>}
 */
const ACTION_PATHS = new Map([
  ['edit_name', '/onboarding'],
  ['edit_basics', '/onboarding'],
  ['add_photos', '/onboarding'],
  ['edit_looking_for', '/onboarding'],
  ['edit_bio', '/onboarding'],
  ['edit_interests', '/onboarding'],
  ['edit_prompts', '/onboarding'],
  ['choose_privacy', '/onboarding'],
  ['open_completion', '/onboarding'],
  ['open_verification', '/verify/request'],
  ['open_reverification', '/profile'],
  ['choose_cover_photo', '/profile'],
]);

/** @param {string | null | undefined} action */
export const actionPath = (action) => (action && ACTION_PATHS.get(action)) || '/profile';

/**
 * Phase 24 (ADR 0117, D3): the profile status card. Pending: the completion hub (done ÷ 9,
 * computed by the server; photos in review do not count). Hidden: the safe reason and its
 * action (D11). Active: nothing.
 */
export function ProfileStatusCard() {
  const profile = useMyProfile();
  const navigate = useNavigate();
  const state = profile.data?.profileState;
  if (!state || state.status === 'active') return null;

  if (state.status === 'pending') {
    const { percent, done, total, optional } = state.completion;
    const optionalDone = optional.filter((o) => o.state === 'done').length;
    return (
      <section className="w-status-card" aria-labelledby="w-status-title">
        <h2 id="w-status-title" className="w-status-card__title">
          {t('profileState.hub.title')}
        </h2>
        <p className="w-status-card__meta">
          {t('profileState.percent', { percent })} · {t('profileState.steps', { done, total })}
        </p>
        <div
          className="w-progress"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-label={t('profileState.percent', { percent })}
        >
          <div className="w-progress__bar" style={{ width: `${percent}%` }} />
        </div>
        <p className="v-field__hint">{t('profileState.hub.body')}</p>
        <ul className="w-status-card__items">
          {completionRows(state).map((row) => (
            <li key={row.key} className={`w-status-item w-status-item--${row.state}`}>
              {row.state === 'done' ? <Icon icon={BadgeCheck} size={16} /> : null}
              <span>{t(/** @type {any} */ (row.labelKey))}</span>
              {row.state === 'done' ? null : (
                <Button variant="ghost" onClick={() => navigate(actionPath(row.action))}>
                  {t(/** @type {any} */ (row.stateKey))}
                </Button>
              )}
            </li>
          ))}
        </ul>
        {optional.length > 0 ? (
          <p className="v-field__hint">
            {t('profileState.optional.title')} ·{' '}
            {t('profileState.steps', { done: optionalDone, total: optional.length })}
          </p>
        ) : null}
        <Button block onClick={() => navigate('/onboarding')}>
          {t('profileState.hub.continue')}
        </Button>
      </section>
    );
  }

  const reason = state.hidden?.reason ?? 'under_review';
  const statusKey = state.status === 'under_review' ? 'underReview' : 'hidden';
  return (
    <section className="w-status-card" role="status">
      <h2 className="w-status-card__title">
        {t(/** @type {any} */ (`profileState.status.${statusKey}`))}
      </h2>
      <p>{t(/** @type {any} */ (`profileState.hidden.${stateCodeKey(reason)}`))}</p>
      {state.hidden?.action ? (
        <Button onClick={() => navigate(actionPath(state.hidden?.action))}>
          {t(/** @type {any} */ (`profileState.action.${stateCodeKey(state.hidden.action)}`))}
        </Button>
      ) : null}
    </section>
  );
}

/** "100% · finish profile" style chip for the header of a pending profile. */
export function CompletionChip() {
  const profile = useMyProfile();
  const state = profile.data?.profileState;
  if (state?.status !== 'pending') return null;
  return (
    <span className="v-chip">{t('profileState.chip', { percent: state.completion.percent })}</span>
  );
}

/**
 * The one-time "You are live!" screen (ADR 0118, D12). Shown once on any device: the server
 * says when (`showActivation`), and closing it records that it was seen.
 */
export function ActivationScreen() {
  const profile = useMyProfile();
  const seen = useMarkActivationSeen();
  const show = profile.data?.profileState?.showActivation === true && !seen.isSuccess;
  const close = () => {
    if (!seen.isPending && !seen.isSuccess) seen.mutate();
  };
  return (
    <Modal open={show} onClose={close} title={t('profileState.activated.title')}>
      <Illustration name="campus" className="w-empty-art" />
      <p>{t('profileState.activated.body')}</p>
      <Button block onClick={close}>
        {t('profileState.activated.cta')}
      </Button>
    </Modal>
  );
}

/**
 * D6: tabs a pending profile cannot use yet (the server refuses them too). Shown in place of
 * the tab while `onboarding.v2` is on.
 */
export function PendingLocked() {
  const navigate = useNavigate();
  return (
    <div className="w-page">
      <section className="w-status-card" role="status">
        <p>{t('profileState.locked')}</p>
        <Button onClick={() => navigate('/onboarding')}>{t('profileState.hub.continue')}</Button>
      </section>
    </div>
  );
}

/**
 * Phase 30 (D1, ADR 0139): shown in place of Clubs, the Feed, the College Hub, Events, Gossip,
 * Radar and People Search for a face-verified account. "Upload student ID" starts the upgrade
 * (a fresh live check, then the ID). The server refuses those features as well.
 */
export function StudentLocked() {
  const navigate = useNavigate();
  return (
    <div className="w-page">
      <section className="w-status-card" role="status" aria-labelledby="student-locked-title">
        <h2 id="student-locked-title" className="w-subtitle">
          {t('student.required.title')}
        </h2>
        <p>{t('student.required.body')}</p>
        <Button onClick={() => navigate('/verify?upgrade=1')}>
          {t('student.required.action')}
        </Button>
      </section>
    </div>
  );
}
