// @ts-check
import { t } from '@vouch/i18n';
import { Wordmark } from '@vouch/ui-web';
import { SignInForm } from '../../features/auth/SignInForm.jsx';
import { campusNight } from '../../shared/assets/index.js';

/**
 * Sign-in: the wordmark, the headline and the form on paper, with the campus picture in a framed
 * card beside them (below the text on phones).
 */
export function SignInPage() {
  return (
    <main className="w-auth">
      <picture className="w-auth__art">
        <source media="(max-width: 899px)" srcSet={campusNight.tall} />
        <img src={campusNight.wide} alt={t('brand.artAlt')} />
      </picture>
      <section className="w-auth__brand" aria-labelledby="brand-title">
        <div className="w-auth__wordmark">
          <Wordmark height={40} />
        </div>
        <p className="w-auth__audience">{t('brand.audience')}</p>
        <h1 id="brand-title" className="w-auth__headline">
          {t('brand.headline.lead')} <span className="v-gold">{t('brand.headline.gold')}</span>{' '}
          {t('brand.headline.end')}
        </h1>
        <p className="w-auth__motto">{t('brand.motto')}</p>
      </section>
      <section className="w-auth__panel">
        <div className="w-auth__card">
          <SignInForm />
        </div>
      </section>
    </main>
  );
}
