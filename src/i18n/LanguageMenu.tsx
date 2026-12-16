import { Flag } from '../hud/Flag';
import { Menu } from '../hud/Menu';
import { useI18n, type Lang } from './I18nProvider';

const LANGS: Lang[] = ['id', 'en'];

/** Decision 101: one button, flag + full name; endonyms in both modes, each item in its own `lang`. */
export function LanguageMenu() {
  const { lang, setLang, t } = useI18n();
  const name = t(`lang.${lang}`);
  return (
    <Menu
      label={t('lang.menu', { name })}
      triggerClass="header-control lang-button"
      trigger={
        <>
          <Flag lang={lang} />
          <span lang={lang}>{name}</span>
        </>
      }
      items={LANGS.map((l) => ({ id: l, label: t(`lang.${l}`), lang: l, icon: <Flag lang={l} /> }))}
      value={lang}
      onSelect={setLang}
      footer={<p className="menu-hint">{t('pref.saved')}</p>}
    />
  );
}
