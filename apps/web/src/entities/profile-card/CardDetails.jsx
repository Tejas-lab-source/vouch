// @ts-check
import { useMyProfile } from '@vouch/features-core';
import { catalogLabel, enumLabel, t } from '@vouch/i18n';
import { Chip } from '@vouch/ui-web';

/**
 * The Profile v2 part of a card (Phase 16): what they are looking for, interests (the ones you
 * share are marked, by comparing with your own list on this device), prompts, lifestyle,
 * languages, home state, height, course and, only when its owner chose to show it, the
 * relationship style. Everything is optional: only what was answered is shown.
 * @param {{ card: Partial<import('@vouch/features-core').ProfileCard>, viewerInterests?: readonly number[] }} props
 */
export function CardDetails({ card, viewerInterests }) {
  const mine = useMyProfile();
  const own = new Set(viewerInterests ?? mine.data?.interests ?? []);
  const interests = card.interests ?? [];
  const lifestyle = Object.entries(card.lifestyle ?? {}).filter(([, v]) => v && v !== 'prefer_not');
  return (
    <div className="w-card__v2">
      {card.lookingFor ? (
        <p>
          <strong>{t('profile.card.lookingFor')}: </strong>
          {enumLabel('lookingFor', card.lookingFor)}
        </p>
      ) : null}
      {card.relationshipStyle ? (
        <p>
          <strong>{t('profile.style.label')}: </strong>
          {enumLabel('relationshipStyle', card.relationshipStyle)}
        </p>
      ) : null}
      {(card.prompts ?? []).map((p) => (
        <section key={p.promptId} className="w-card__prompt">
          <h3 className="w-card__prompt-q">{catalogLabel('prompt', p.promptId)}</h3>
          <p>{p.answer}</p>
        </section>
      ))}
      {interests.length > 0 ? (
        <section aria-label={t('profile.card.interests')}>
          <h3 className="w-card__prompt-q">{t('profile.card.interests')}</h3>
          <ul className="w-chips">
            {interests.map((id) => (
              <li key={id} className="w-chip-item">
                <span className="v-chip" data-shared={own.has(id) ? 'true' : undefined}>
                  {catalogLabel('interest', id)}
                  {own.has(id) ? (
                    <span className="w-sr-only"> ({t('profile.card.shared')})</span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <div className="w-chips">
        {lifestyle.map(([key, value]) => (
          <Chip key={key}>{enumLabel(/** @type {any} */ (key), String(value))}</Chip>
        ))}
        {card.homeState ? (
          <Chip>{`${t('profile.card.from')} ${catalogLabel('state', card.homeState)}`}</Chip>
        ) : null}
        {card.course ? <Chip>{catalogLabel('course', card.course)}</Chip> : null}
        {card.heightCm ? <Chip>{t('profile.card.height', { cm: card.heightCm })}</Chip> : null}
        {(card.languages ?? []).length > 0 ? (
          <Chip>
            {t('profile.card.languages')}:{' '}
            {(card.languages ?? []).map((id) => catalogLabel('language', id)).join(', ')}
          </Chip>
        ) : null}
      </div>
    </div>
  );
}
