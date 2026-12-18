import { Flag } from '../hud/Flag';
import { Menu } from '../hud/Menu';
import { useI18n, type Lang } from './I18nProvider';

const LANGS: Lang[] = ['id', 'en'];

/** Decision 143: the button shows the flag only, named and tooltipped "Bahasa: Bahasa Indonesia"; the menu keeps flag + endonym, each item in its own `lang`. */
export function LanguageMenu() {
  const { lang, setLang, t } = useI18n();
  const name = t(`lang.${lang}`);
  return (
    <Menu
      label={t('lang.menu', { name })}
      tip
      triggerClass="header-control lang-button"
      trigger={
        <>
          <Flag lang={lang} />
          {/* Phones list the header tools in a sheet, where every tool is named. */}
          <span className="tool-label" lang={lang} aria-hidden="true">
            {name}
          </span>
        </>
      }
      items={LANGS.map((l) => ({ id: l, label: t(`lang.${l}`), lang: l, icon: <Flag lang={l} /> }))}
      value={lang}
      onSelect={setLang}
      footer={<p className="menu-hint">{t('pref.saved')}</p>}
    />
  );
}
