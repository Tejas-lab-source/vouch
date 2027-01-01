// @ts-check
import { mainPhotoProblem, photosChecking, MIN_PHOTOS } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Button, Camera, Dices, GraduationCap, Icon } from '@vouch/ui-web';
import { useNavigate } from 'react-router';

/**
 * Phase 33 (Stage 2): what the photo check means for this person right now, in one line.
 * Returns null when there is nothing to say (photos approved, or none yet uploaded).
 * @param {{ profile: import('@vouch/features-core').OwnProfile }} props
 */
export function PhotoCheckNotice({ profile }) {
  const problem = mainPhotoProblem(profile);
  const live = profile.photos.filter((p) => p.status !== 'rejected').length;
  const rejected = profile.photos.some((p) => p.status === 'rejected');
  if (problem) {
    return (
      <p className="w-photo-check w-photo-check--warn" role="status">
        {t(problem === 'none' ? 'simple.photos.main.none' : 'simple.photos.main.many')}
      </p>
    );
  }
  if (rejected && live < MIN_PHOTOS) {
    return (
      <p className="w-photo-check w-photo-check--warn" role="alert">
        {t('simple.photos.rejected')}
      </p>
    );
  }
  if (photosChecking(profile) > 0) {
    return (
      <div className="w-photo-check" role="status">
        <Icon icon={Camera} size={18} />
        <div>
          <strong>{t('simple.photos.checking.title')}</strong>
          <p>{t('simple.photos.checking.body')}</p>
        </div>
      </div>
    );
  }
  return null;
}

/** Three example profiles, clearly marked, with no names, faces or photos of real people. */
const EXAMPLES = /** @type {const} */ ([
  { icon: Camera, interests: 'simple.example.one.interests', prompt: 'simple.example.one.prompt' },
  { icon: Dices, interests: 'simple.example.two.interests', prompt: 'simple.example.two.prompt' },
  {
    icon: GraduationCap,
    interests: 'simple.example.three.interests',
    prompt: 'simple.example.three.prompt',
  },
]);

/** Phase 33: illustrated example cards, each marked "Example". */
export function ExampleCards() {
  return (
    <ul className="w-examples">
      {EXAMPLES.map((example) => (
        <li key={example.prompt} className="w-example" aria-label={t('simple.example.label')}>
          <div className="w-example__art" aria-hidden="true">
            <Icon icon={example.icon} size={48} />
          </div>
          <span className="w-example__badge">{t('simple.example.badge')}</span>
          <p className="w-example__interests">{t(example.interests)}</p>
          <p className="w-example__prompt">{t(example.prompt)}</p>
        </li>
      ))}
    </ul>
  );
}

/**
 * Phase 33 (`onboarding.simple.v1`): Discover while the profile waits for its photos. The person
 * can look around the app; real people appear once 2 photos are approved (nobody sees them
 * before that, and they see nobody: a hidden person never browses others).
 * @param {{ profile: import('@vouch/features-core').OwnProfile }} props
 */
export function PhotoCheckPanel({ profile }) {
  const navigate = useNavigate();
  return (
    <section className="w-photo-wait" aria-labelledby="w-photo-wait-title">
      <h2 id="w-photo-wait-title" className="w-title">
        {t('simple.discover.waiting.title')}
      </h2>
      <PhotoCheckNotice profile={profile} />
      <p>{t('simple.discover.waiting.body')}</p>
      <div className="w-row">
        <Button onClick={() => navigate('/profile#photos')}>{t('simple.discover.photos')}</Button>
        <Button variant="ghost" onClick={() => navigate('/profile')}>
          {t('simple.discover.editProfile')}
        </Button>
      </div>
      <ExampleCards />
    </section>
  );
}
