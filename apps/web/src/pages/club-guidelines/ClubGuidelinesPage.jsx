// @ts-check
import { clubGuidelines, LATEST_CLUB_GUIDELINES } from '@vouch/i18n/club-guidelines';
import { t } from '@vouch/i18n';
import { Card } from '@vouch/ui-web';

/** The club posting guidelines (Phase 15B; public, so they can be read before asking). */
export function ClubGuidelinesPage() {
  const guidelines = clubGuidelines(LATEST_CLUB_GUIDELINES);
  if (!guidelines) return null;
  return (
    <main className="w-page w-page--narrow w-stack">
      <h1 className="w-title">{t('clubGuidelines.title')}</h1>
      <p className="w-muted">
        {t('clubGuidelines.version', {
          version: guidelines.version,
          date: guidelines.effectiveDate,
        })}
      </p>
      {guidelines.sections.map((section) => (
        <Card as="section" key={section.heading}>
          <h2 className="w-subtitle">{section.heading}</h2>
          <ul>
            {section.points.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </Card>
      ))}
    </main>
  );
}
