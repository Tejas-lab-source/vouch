// @ts-check
import {
  clockTime,
  FREE_NOW_ACTIVITIES,
  FREE_NOW_AUDIENCES,
  freeNowScreen,
  minutesLeft,
  sharedLabel,
  sharedThings,
  useFreeNow,
  useFreeNowActions,
  useFreeNowCampus,
  useMyProfile,
} from '@vouch/features-core';
import { t, tx } from '@vouch/i18n';
import {
  Avatar,
  Button,
  EmptyState,
  Icon,
  icons,
  Modal,
  Skeleton,
  StatusBadge,
  Toast,
} from '@vouch/ui-web';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router';

/** @typedef {import('@vouch/i18n').MessageKey} MessageKey */

/** @param {() => void} notify */
const subscribeOnline = (notify) => {
  globalThis.addEventListener('online', notify);
  globalThis.addEventListener('offline', notify);
  return () => {
    globalThis.removeEventListener('online', notify);
    globalThis.removeEventListener('offline', notify);
  };
};
const useOnline = () =>
  useSyncExternalStore(
    subscribeOnline,
    () => globalThis.navigator.onLine,
    () => true,
  );

/** Re-renders once a minute so "minutes left" and expiry stay right (no request is made). */
function useMinuteTick() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

/**
 * Phase 34 — Free now, a tab inside Discover (flag `free_now.v1`). No location is asked for or
 * shown: it is "free for an hour" on your own campus. The server decides who is listed, applies
 * the crowd rule and decides who can be waved at; this screen only shows its answers. It is read
 * when it opens, on Refresh, and when the realtime connection says a wave arrived.
 * `campusPicker` renders the existing campus picker (passed in by the page: features do not
 * import each other).
 * @param {{ campusPicker?: (context: any) => import('react').ReactNode }} props
 */
export function FreeNowTab({ campusPicker }) {
  const view = useFreeNow();
  const online = useOnline();
  const now = useMinuteTick();
  const screen = freeNowScreen(view, { online, now });
  const actions = useFreeNowActions();
  // The opened wave is kept as it was shown, so reading the list again never closes it.
  const [wave, setOpenWave] = useState(/** @type {any} */ (null));
  const data = /** @type {any} */ (view.data);

  return (
    <section className="w-free" aria-labelledby="free-now-title" data-testid="free-now">
      {screen === 'loading' ? (
        <div aria-busy="true" aria-label={t('freeNow.loading')}>
          <Skeleton height={180} />
        </div>
      ) : null}
      {screen === 'offline' ? <EmptyState icon={icons.info} title={t('freeNow.offline')} /> : null}
      {screen === 'error' || screen === 'disabled' ? (
        <EmptyState
          icon={icons.warning}
          title={t('freeNow.error')}
          action={
            <Button variant="secondary" onClick={() => void view.refetch()}>
              {t('freeNow.retry')}
            </Button>
          }
        />
      ) : null}
      {screen === 'campus' ? <CampusStep campusPicker={campusPicker} /> : null}
      {screen === 'not_free' ? <StartStep actions={actions} /> : null}
      {screen === 'expired' ? (
        <>
          <EmptyState
            icon={icons.pending}
            title={t('freeNow.expired.title')}
            body={t('freeNow.expired.body')}
          />
          <StartStep actions={actions} />
        </>
      ) : null}
      {screen === 'quiet' || screen === 'list' ? (
        <>
          <FreeBar
            me={data.me}
            now={now}
            onDone={() => actions.end.mutate()}
            ending={actions.end.isPending}
          />
          {data.waves.length > 0 ? (
            <section className="w-free__waves" aria-label={t('freeNow.waves.title')}>
              <h2 className="w-free__subtitle">{t('freeNow.waves.title')}</h2>
              <ul className="w-free__list">
                {data.waves.map((/** @type {any} */ w) => (
                  <li key={w.waveId}>
                    <button
                      type="button"
                      className="w-free__wave"
                      onClick={() => setOpenWave(w)}
                      data-testid="free-now-wave-open"
                    >
                      <Avatar
                        src={w.card.photos.at(0)?.w400 ?? null}
                        alt=""
                        name={w.card.name}
                        size={48}
                      />
                      <span>{t('freeNow.incoming.title', { name: w.card.name })}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {screen === 'quiet' ? (
            <QuietStep />
          ) : (
            <PeopleList people={data.people} actions={actions} />
          )}
          <div className="w-row">
            <Button
              variant="ghost"
              loading={view.isFetching}
              onClick={() => void view.refetch()}
              data-testid="free-now-refresh"
            >
              {t('freeNow.list.refresh')}
            </Button>
          </div>
        </>
      ) : null}
      {wave ? (
        <IncomingWave wave={wave} actions={actions} onClose={() => setOpenWave(null)} />
      ) : null}
    </section>
  );
}

/** @param {{ campusPicker?: (context: any) => import('react').ReactNode }} props */
function CampusStep({ campusPicker }) {
  const campus = useFreeNowCampus();
  return (
    <div className="w-stack">
      <h2 id="free-now-title" className="w-free__title">
        {t('freeNow.campus.title')}
      </h2>
      <p className="w-muted">{t('freeNow.campus.body')}</p>
      {campus.data ? (campusPicker?.(campus.data) ?? null) : <Skeleton height={120} />}
    </div>
  );
}

/** @param {{ actions: ReturnType<typeof useFreeNowActions> }} props */
function StartStep({ actions }) {
  const [activity, setActivity] = useState(/** @type {string} */ ('chai'));
  const [audience, setAudience] = useState(/** @type {string} */ ('everyone'));
  const code = /** @type {any} */ (actions.start.error)?.code;
  return (
    <form
      className="w-stack"
      onSubmit={(e) => {
        e.preventDefault();
        actions.start.mutate({ activity, audience });
      }}
    >
      <h2 id="free-now-title" className="w-free__title">
        {t('freeNow.start.title')}
      </h2>
      <Choices
        label={t('freeNow.start.activity')}
        value={activity}
        onChange={setActivity}
        options={FREE_NOW_ACTIVITIES.map((a) => ({ id: a, label: t(`freeNow.activity.${a}`) }))}
        testId="free-now-activity"
      />
      <Choices
        label={t('freeNow.start.audience')}
        value={audience}
        onChange={setAudience}
        options={FREE_NOW_AUDIENCES.map((a) => ({ id: a, label: t(`freeNow.audience.${a}`) }))}
        testId="free-now-audience"
      />
      {actions.start.isError ? (
        <Toast
          tone="error"
          message={t(code === 'PROFILE_INCOMPLETE' ? 'error.profileIncomplete' : 'freeNow.error')}
        />
      ) : null}
      <Button type="submit" loading={actions.start.isPending} data-testid="free-now-start">
        {t('freeNow.start.button')}
      </Button>
      <p className="w-free__note">
        <Icon icon={icons.private} size={16} />
        {t('freeNow.start.note')}
      </p>
    </form>
  );
}

/**
 * A single-choice group (radio semantics, 44 px targets).
 * @param {{ label: string, value: string, onChange: (v: string) => void, options: { id: string, label: string }[], testId: string }} props
 */
function Choices({ label, value, onChange, options, testId }) {
  return (
    <fieldset className="w-free__choices" data-testid={testId}>
      <legend className="w-free__legend">{label}</legend>
      <div className="w-free__choice-row" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={value === o.id}
            className="w-free__choice"
            onClick={() => onChange(o.id)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** @param {{ me: any, now: number, onDone: () => void, ending: boolean }} props */
function FreeBar({ me, now, onDone, ending }) {
  if (!me) return null;
  return (
    <div className="w-free__bar" role="status" data-testid="free-now-bar">
      <div>
        <p className="w-free__bar-title">{tx(`freeNow.bar.${me.activity}`)}</p>
        <p className="w-free__bar-left">
          {t('freeNow.bar.left', { n: minutesLeft(me.endsAt, now) })}
        </p>
      </div>
      <Button variant="secondary" onClick={onDone} loading={ending} data-testid="free-now-done">
        {t('freeNow.bar.done')}
      </Button>
    </div>
  );
}

/** @param {{ people: any[], actions: ReturnType<typeof useFreeNowActions> }} props */
function PeopleList({ people, actions }) {
  const me = useMyProfile();
  return (
    <section aria-labelledby="free-now-title">
      <h2 id="free-now-title" className="w-free__title">
        {t('freeNow.list.title')}
      </h2>
      <ul className="w-free__list" data-testid="free-now-list">
        {people.map((p) => {
          const common = sharedThings(me.data, p.card, 1).at(0);
          return (
            <li key={p.card.userId} className="w-free__person" data-testid="free-now-person">
              <Avatar src={p.card.photos.at(0)?.w400 ?? null} alt="" name={p.card.name} size={56} />
              <div className="w-free__person-text">
                <p className="w-free__name">
                  {p.card.name}, {p.card.age}
                </p>
                <p className="w-free__until">
                  {tx(`freeNow.until.${p.activity}`, { time: clockTime(p.until) })}
                </p>
                {common ? (
                  <p className="w-free__common">
                    {t('freeNow.common', { thing: sharedLabel(common) })}
                  </p>
                ) : null}
              </div>
              <Button
                variant="secondary"
                disabled={p.waved}
                aria-label={
                  p.waved ? t('freeNow.waved') : t('freeNow.waveLabel', { name: p.card.name })
                }
                onClick={() => actions.wave.mutate(p.card.userId)}
                data-testid="free-now-wave"
              >
                {p.waved ? t('freeNow.waved') : t('freeNow.wave')}
              </Button>
            </li>
          );
        })}
      </ul>
      <p className="w-free__note">{t('freeNow.list.note')}</p>
    </section>
  );
}

function QuietStep() {
  const [copied, setCopied] = useState(false);
  const invite = async () => {
    const text = `${t('freeNow.quiet.shareText')} ${globalThis.location.origin}`;
    try {
      if (navigator.share) {
        await navigator.share({ text });
        return;
      }
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // The share sheet was closed: nothing to do.
    }
  };
  return (
    <div data-testid="free-now-quiet">
      <EmptyState
        icon={icons.pending}
        title={t('freeNow.quiet.title')}
        body={t('freeNow.quiet.body')}
        action={
          <Button variant="secondary" onClick={() => void invite()}>
            {t('freeNow.quiet.invite')}
          </Button>
        }
      />
      {copied ? <Toast message={t('freeNow.quiet.copied')} /> : null}
    </div>
  );
}

/** @param {{ wave: any, actions: ReturnType<typeof useFreeNowActions>, onClose: () => void }} props */
function IncomingWave({ wave, actions, onClose }) {
  const navigate = useNavigate();
  const me = useMyProfile();
  const common = sharedThings(me.data, wave.card, 2);
  const name = wave.card.name;
  return (
    <Modal open onClose={onClose} title={t('freeNow.incoming.title', { name })}>
      <div className="w-free__incoming" data-testid="free-now-incoming">
        <img className="w-free__photo" src={wave.card.photos.at(0)?.w1080 ?? ''} alt={name} />
        <p className="w-free__until">
          {tx(`freeNow.until.${wave.activity}`, { time: clockTime(wave.until) })}
        </p>
        {wave.card.verification ? (
          <StatusBadge status="verified">{t('freeNow.incoming.verified')}</StatusBadge>
        ) : null}
        {common.length > 0 ? (
          <p className="w-free__common">
            {t('freeNow.incoming.common')}: {common.map(sharedLabel).join(', ')}
          </p>
        ) : null}
        {actions.waveBack.isError ? <Toast tone="error" message={t('freeNow.error')} /> : null}
        <Button
          loading={actions.waveBack.isPending}
          onClick={() =>
            actions.waveBack.mutate(wave.waveId, {
              onSuccess: (r) => navigate(`/chats/${r.matchId}`),
            })
          }
          data-testid="free-now-wave-back"
        >
          {t('freeNow.incoming.back')}
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            actions.dismiss.mutate(wave.waveId);
            onClose();
          }}
          data-testid="free-now-not-now"
        >
          {t('freeNow.incoming.notNow')}
        </Button>
        <p className="w-free__note">{t('freeNow.incoming.note', { name })}</p>
      </div>
    </Modal>
  );
}
