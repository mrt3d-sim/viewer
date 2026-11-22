import { useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { useI18n } from './I18nProvider';
import type { Lang, MessageKey } from './I18nProvider';

const OPTIONS: { lang: Lang; label: MessageKey; short: MessageKey }[] = [
  { lang: 'id', label: 'lang.id', short: 'lang.short.id' },
  { lang: 'en', label: 'lang.en', short: 'lang.short.en' },
];

const segment = (selected: boolean) =>
  ({
    padding: '4px 12px',
    font: 'inherit',
    cursor: 'pointer',
    borderRadius: 'var(--radius-pill)',
    border: '1px solid var(--color-control-border)',
    background: selected ? 'var(--color-primary)' : 'transparent',
    color: selected ? 'var(--color-on-primary)' : 'var(--color-on-sign)',
  }) as const;

export function LanguageToggle() {
  const { lang, setLang, t } = useI18n();
  const refs = useRef<Record<Lang, HTMLButtonElement | null>>({ id: null, en: null });

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const dir =
      e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (dir === 0) return;
    e.preventDefault();
    const i = OPTIONS.findIndex((o) => o.lang === lang);
    const next = OPTIONS[(i + dir + OPTIONS.length) % OPTIONS.length];
    if (!next) return;
    setLang(next.lang);
    refs.current[next.lang]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={t('lang.group')}
      onKeyDown={onKeyDown}
      className="lang-toggle"
      style={{ display: 'inline-flex', gap: 0 }}
    >
      {OPTIONS.map((o) => {
        const selected = o.lang === lang;
        return (
          <button
            key={o.lang}
            ref={(el) => {
              refs.current[o.lang] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={t(o.label)}
            tabIndex={selected ? 0 : -1}
            onClick={() => setLang(o.lang)}
            style={segment(selected)}
          >
            {t(o.short)}
          </button>
        );
      })}
    </div>
  );
}
