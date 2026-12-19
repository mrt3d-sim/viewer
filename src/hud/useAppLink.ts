import { appUrl } from '../config';
import { useI18n } from '../i18n/I18nProvider';
import { useTheme } from '../theme/theme';

/** Builds links to the other apps with the current theme and language. They know light, dark and system; "follow simulated day/night" sends what shows now (decision 144). */
export function useAppLink(): (base: string) => string {
  const { lang } = useI18n();
  const { pref, resolved } = useTheme();
  return (base) => appUrl(base, pref === 'sim' ? resolved : pref, lang);
}
