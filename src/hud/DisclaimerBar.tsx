import { Info } from 'lucide-react';
import { useI18n } from '../i18n/I18nProvider';

export function DisclaimerBar() {
  const { lang, t } = useI18n();
  return (
    <div className="disclaimer-bar">
      <Info size={16} aria-hidden="true" />
      <div>
        {lang === 'id' ? <p lang="id">{t('disclaimer.id')}</p> : null}
        <p lang="en" className={lang === 'id' ? 'disclaimer-sub' : undefined}>
          {t('disclaimer.en')}
        </p>
      </div>
    </div>
  );
}
