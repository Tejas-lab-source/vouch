// @ts-check
import { useGossipSupport } from '@vouch/features-core';
import { t } from '@vouch/i18n';
import { Card } from '@vouch/ui-web';

/**
 * A kind support screen for a post that was not published because of what it said about self
 * harm or sexual violence (ADR 0075). The numbers and committees come from the server's
 * configuration; nothing is hard-coded here.
 * @param {{ kind: 'self_harm' | 'sexual_violence' }} props
 */
export function GossipSupport({ kind }) {
  const support = useGossipSupport();
  const data = kind === 'self_harm' ? support.data?.selfHarm : support.data?.sexualViolence;
  return (
    <Card as="section" role="region" aria-labelledby="gossip-support" className="w-gossip-support">
      <h2 id="gossip-support" className="w-subtitle">
        {t(
          kind === 'self_harm'
            ? 'gossip.support.selfHarm.title'
            : 'gossip.support.sexualViolence.title',
        )}
      </h2>
      <p>
        {t(
          kind === 'self_harm'
            ? 'gossip.support.selfHarm.body'
            : 'gossip.support.sexualViolence.body',
        )}
      </p>
      {data && data.resources.length > 0 ? (
        <ul className="w-list">
          {data.resources.map((/** @type {any} */ r) => (
            <li key={r.label}>
              <strong>{r.label}</strong>
              {r.phone ? (
                <>
                  {' '}
                  <a href={`tel:${r.phone.replace(/[^+\d]/g, '')}`}>{r.phone}</a>
                </>
              ) : null}
              {r.email ? (
                <>
                  {' '}
                  <a href={`mailto:${r.email}`}>{r.email}</a>
                </>
              ) : null}
              {r.url ? (
                <>
                  {' '}
                  <a href={r.url} rel="noreferrer noopener">
                    {r.url}
                  </a>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="w-muted">{t('gossip.support.none')}</p>
      )}
      {data?.safetyHelpUrl ? (
        <p>
          <a href="/safety/help">{t('gossip.support.help')}</a>
        </p>
      ) : (
        <p>
          <a href="/safety/help">{t('gossip.support.help')}</a>
        </p>
      )}
      {data?.supportEmail ? (
        <p className="w-muted">{t('gossip.support.email', { email: data.supportEmail })}</p>
      ) : null}
    </Card>
  );
}
