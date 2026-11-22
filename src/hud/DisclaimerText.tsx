import { useI18n } from '../i18n/I18nProvider';

export function DisclaimerText() {
  const { lang, t } = useI18n();
  return (
    <div>
      {lang === 'id' ? <p lang="id">{t('disclaimer.id')}</p> : null}
      <p lang="en" className={lang === 'id' ? 'disclaimer-sub' : undefined}>
        {t('disclaimer.en')}
      </p>
    </div>
  );
}
