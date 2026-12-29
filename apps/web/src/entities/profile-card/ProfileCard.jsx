// @ts-check
import { collegeChip, lockTeaser, useCardSignals, verificationKey } from '@vouch/features-core';
import { enumLabel, t, whyTexts } from '@vouch/i18n';
import { Button, Chip, GraduationCap, Icon, Lock, StatusBadge } from '@vouch/ui-web';
import { useEffect, useRef, useState } from 'react';
import { CardDetails } from './CardDetails.jsx';

/**
 * Someone's profile card: the 400 px photo with the name over a soft gradient, the college as a
 * chip, then "View profile" for the bio and every photo at 1080 px. Images load lazily and are
 * cached by the browser. Only fields we have are shown (name, age, college, bio, photos).
 * `track` is set only for the deck: it reports how long the full profile was open (a bucket) and
 * whether 3 or more photos were looked at (ADR 0055), when the server has tracking on.
 * @param {{ card: import('@vouch/features-core').ProfileCard, badges?: import('react').ReactNode, actions?: import('react').ReactNode, headingLevel?: 2 | 3, track?: boolean, onPhotoError?: () => void }} props
 */
export function ProfileCard({
  card,
  badges = null,
  actions = null,
  headingLevel = 2,
  track = false,
  onPhotoError,
}) {
  const [open, setOpen] = useState(false);
  const signals = useCardSignals(card, track);
  const details = useRef(/** @type {HTMLDivElement | null} */ (null));
  useEffect(() => {
    const root = details.current;
    if (!open || !root || !track || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) signals.photoSeen(Number(entry.target.getAttribute('data-i')));
        }
      },
      { threshold: 0.5 },
    );
    for (const img of root.querySelectorAll('img[data-i]')) observer.observe(img);
    return () => observer.disconnect();
  }, [open, track, signals]);
  const toggle = () => {
    if (open) signals.closed();
    else signals.opened();
    setOpen(!open);
  };
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  const label = t('deck.card.label', { name: card.name, age: card.age });
  const main = card.photos.at(0);
  const teaser = lockTeaser(card);
  return (
    <article className="w-card" aria-label={label}>
      <div className="w-card__media">
        {main ? (
          <img
            className="w-card__photo"
            src={main.w400}
            alt={t('deck.card.photo', { n: 1, name: card.name })}
            width={400}
            height={500}
            loading="lazy"
            decoding="async"
            onError={onPhotoError}
          />
        ) : (
          <div className="w-card__photo" />
        )}
        {card.photos.length > 1 ? (
          <span className="w-card__count" aria-hidden="true">
            1 / {card.photos.length}
          </span>
        ) : null}
      </div>
      <div className="w-card__body">
        <Heading className="w-card__title">{label}</Heading>
        <div className="w-row">
          {/* Phase 30 (D4): no college chip for a face-verified account. */}
          {collegeChip(card) ? (
            <Chip>
              <Icon icon={GraduationCap} size={16} />
              <span title={card.collegeName}>{collegeChip(card)}</span>
            </Chip>
          ) : null}
          {/* Phase 24 (ADR 0113, D1): someone from another campus in the cluster. */}
          {card.visiting && collegeChip(card) ? (
            <Chip>{t('discovery.visiting', { college: collegeChip(card) ?? '' })}</Chip>
          ) : null}
          {/* Phase 15A (ADR 0029): every card says how the student was verified. */}
          <StatusBadge status="verified">{t(verificationKey(card))}</StatusBadge>
          {badges}
        </div>
        {teaser ? (
          <p className="w-card__lock" role="note">
            <Icon icon={Lock} size={16} />
            {t(teaser.key, { count: teaser.count })}
          </p>
        ) : null}
        {card.bio && !open ? <p className="w-card__bio">{card.bio}</p> : null}
        {!open && card.lookingFor ? (
          <p className="w-card__looking">{enumLabel('lookingFor', card.lookingFor)}</p>
        ) : null}
        <Button variant="ghost" aria-expanded={open} onClick={toggle}>
          {open ? t('deck.card.less') : t('deck.card.more')}
        </Button>
        <WhyThisPerson why={card.why} />
        {open ? (
          <div className="w-card__details" ref={details}>
            {card.bio ? <p>{card.bio}</p> : null}
            <CardDetails card={card} />
            {card.photos.map((photo, i) => (
              <img
                key={photo.w1080}
                data-i={i}
                className="w-card__detail-photo"
                src={photo.w1080}
                alt={t('deck.card.photo', { n: i + 1, name: card.name })}
                width={1080}
                height={1350}
                loading="lazy"
                decoding="async"
                onError={onPhotoError}
              />
            ))}
          </div>
        ) : null}
        {actions}
      </div>
    </article>
  );
}

/**
 * "Why this person?" (Phase 17, ADR 0059): one or two plain reasons the server chose, each from
 * what is on both cards. Nothing here is a score, and nothing says anyone liked you.
 * @param {{ why?: ReadonlyArray<{ kind: string, [key: string]: any }> }} props
 */
function WhyThisPerson({ why }) {
  const [shown, setShown] = useState(false);
  const texts = whyTexts(why);
  if (texts.length === 0) return null;
  return (
    <div className="w-card__why">
      <Button variant="ghost" aria-expanded={shown} onClick={() => setShown(!shown)}>
        {t('deck.why.button')}
      </Button>
      {shown ? (
        <ul className="w-card__why-list" aria-label={t('deck.why.title')}>
          {texts.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
