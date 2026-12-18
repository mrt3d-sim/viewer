import { useI18n } from '../i18n/I18nProvider';

/** NFR-10, decision 142: one line in the active language only. */
export function DisclaimerText() {
  const { lang, t } = useI18n();
  return <p lang={lang}>{t(lang === 'id' ? 'disclaimer.id' : 'disclaimer.en')}</p>;
}
