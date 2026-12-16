import { useState } from 'react';
import { exclusionKey } from '../lib/practice/sendLearningActivity';
import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { FeedbackFormContent, Footer, getFeedbackLearningMethodOptions, getFeedbackSignalOptions } from './Footer';
import { LanguageSwitcher } from './LanguageSwitcher';
import { Logo } from './Logo';
import { SpelioSocialLinks } from './SpelioSocialLinks';
import type { InterfaceLanguage, Translate } from '../i18n';

type PublicPageShellProps = {
  children: ReactNode;
  beforeFooter?: ReactNode;
  contentClassName?: string;
  interfaceLanguage: InterfaceLanguage;
  onBack: () => void;
  onHome: () => void;
  onInterfaceLanguageChange: (language: InterfaceLanguage) => void;
  titleId: string;
  t: Translate;
};

export function PublicPageShell({
  beforeFooter,
  children,
  contentClassName = '',
  interfaceLanguage,
  onBack,
  onHome,
  onInterfaceLanguageChange,
  titleId,
  t
}: PublicPageShellProps) {
  return (
    <main className="how-page public-info-page">
      <PublicPageUtilityHeader
        interfaceLanguage={interfaceLanguage}
        onBack={onBack}
        onInterfaceLanguageChange={onInterfaceLanguageChange}
        t={t}
      />

      <div className="how-page-logo public-info-logo">
        <Logo onClick={onHome} backHomeLabel={t('how.backHomeLabel')} />
      </div>

      <section className={['public-info-content', contentClassName].filter(Boolean).join(' ')} aria-labelledby={titleId}>
        {children}
      </section>

      {beforeFooter}
      <Footer
        className="home-footer public-info-footer"
        variant="home"
        interfaceLanguage={interfaceLanguage}
        onInterfaceLanguageChange={onInterfaceLanguageChange}
        t={t}
      />
    </main>
  );
}

export function PublicPageUtilityHeader({
  className = '',
  interfaceLanguage,
  leftControl,
  onBack,
  onInterfaceLanguageChange,
  t
}: {
  className?: string;
  interfaceLanguage: InterfaceLanguage;
  leftControl?: ReactNode;
  onBack?: () => void;
  onInterfaceLanguageChange: (language: InterfaceLanguage) => void;
  t: Translate;
}) {
  const resolvedLeftControl = leftControl ?? (
    <button className="how-back-button" type="button" onClick={onBack} aria-label={t('publicPages.backLabel')}>
      <ArrowLeft size={24} strokeWidth={2.1} aria-hidden="true" />
    </button>
  );

  return (
    <div className={['public-page-utility-header', className].filter(Boolean).join(' ')}>
      <div className="public-page-left-control">
        {resolvedLeftControl}
      </div>
      <div className="homepage-utility">
        <LanguageSwitcher
          interfaceLanguage={interfaceLanguage}
          onInterfaceLanguageChange={onInterfaceLanguageChange}
          t={t}
          variant="homepageTop"
        />
      </div>
    </div>
  );
}

export function FeedbackPage({
  interfaceLanguage,
  onBack,
  onHome,
  onInterfaceLanguageChange,
  t
}: {
  interfaceLanguage: InterfaceLanguage;
  onBack: () => void;
  onHome: () => void;
  onInterfaceLanguageChange: (language: InterfaceLanguage) => void;
  t: Translate;
}) {
  const feedbackSignalOptions = getFeedbackSignalOptions(t);
  const learningMethodOptions = getFeedbackLearningMethodOptions(t);

  return (
    <PublicPageShell
      interfaceLanguage={interfaceLanguage}
      onBack={onBack}
      onHome={onHome}
      onInterfaceLanguageChange={onInterfaceLanguageChange}
      titleId="feedback-page-title"
      t={t}
    >
      <h1 className="public-info-title" id="feedback-page-title">{t('footer.feedback')}</h1>
      <FeedbackFormContent
        t={t}
        feedbackSignalOptions={feedbackSignalOptions}
        learningMethodOptions={learningMethodOptions}
        className="public-feedback-body"
      />
    </PublicPageShell>
  );
}

export function PrivacyPage({
  interfaceLanguage,
  onBack,
  onHome,
  onInterfaceLanguageChange,
  t
}: {
  interfaceLanguage: InterfaceLanguage;
  onBack: () => void;
  onHome: () => void;
  onInterfaceLanguageChange: (language: InterfaceLanguage) => void;
  t: Translate;
}) {
  const [excluded, setExcluded] = useState(() => {
    try { return localStorage.getItem(exclusionKey) === '1'; }
    catch { return true; }
  });
  const [saveFailed, setSaveFailed] = useState(false);
  return (
    <PublicPageShell
      interfaceLanguage={interfaceLanguage}
      onBack={onBack}
      onHome={onHome}
      onInterfaceLanguageChange={onInterfaceLanguageChange}
      titleId="privacy-page-title"
      t={t}
    >
      <h1 className="public-info-title" id="privacy-page-title">{t('footer.privacyTitle')}</h1>
      <div className="public-info-body modal-text">
        <p>{t('footer.privacyBody1')}</p>
        <p>{t('footer.privacyBody2')}</p>
        <p>{t('footer.privacyBody3')}</p>
        <p>{t('footer.privacyBody4')}</p>
        <p>{t('footer.learningPrivacy')}</p>
        <label className="flex items-start gap-3">
          <input type="checkbox" className="mt-1" checked={excluded} onChange={event => {
            const checked = event.target.checked;
            try {
              if (checked) localStorage.setItem(exclusionKey, '1');
              else localStorage.removeItem(exclusionKey);
              setExcluded(checked);
              setSaveFailed(false);
            } catch { setSaveFailed(true); }
          }} />
          {t('footer.excludeLearning')}
        </label>
        {saveFailed && <p role="alert">{t('footer.preferenceFailed')}</p>}
        <p>{t('footer.privacyBody5')}</p>
      </div>
    </PublicPageShell>
  );
}

export function AboutPage({
  interfaceLanguage,
  onBack,
  onHome,
  onInterfaceLanguageChange,
  t
}: {
  interfaceLanguage: InterfaceLanguage;
  onBack: () => void;
  onHome: () => void;
  onInterfaceLanguageChange: (language: InterfaceLanguage) => void;
  t: Translate;
}) {
  return (
    <PublicPageShell
      beforeFooter={<SpelioSocialLinks t={t} />}
      interfaceLanguage={interfaceLanguage}
      onBack={onBack}
      onHome={onHome}
      onInterfaceLanguageChange={onInterfaceLanguageChange}
      titleId="about-page-title"
      t={t}
    >
      <h1 className="public-info-title" id="about-page-title">{t('footer.aboutTitle')}</h1>
      <div className="public-info-body modal-text">
        <p>{t('footer.aboutBody1')}</p>
        <p>{t('footer.aboutBody2')}</p>
        <p>{t('footer.aboutBody3')}</p>
        <p>{t('footer.aboutBody4')}</p>
        <p>
          {t('footer.aboutBody5ResourcePrefix')}
          <a href="https://www.saysomethingin.com/" target="_blank" rel="noopener noreferrer">
            {t('footer.aboutBody5ResourceLinkText')}
          </a>
          {t('footer.aboutBody5ResourceSuffix')}
        </p>
        <p>{t('footer.aboutBody6')}</p>
        <p>{t('footer.aboutBody7')}</p>
      </div>
    </PublicPageShell>
  );
}
