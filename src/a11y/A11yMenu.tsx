import { PersonStanding, X } from 'lucide-react';
import { useCallback, useId, useRef, useState } from 'react';
import { appUrl, type AppConfig } from '../config';
import { useDismiss } from '../hud/Menu';
import { useMedia } from '../hud/useMedia';
import { useI18n, type MessageKey } from '../i18n/I18nProvider';
import { useLinkTheme } from '../theme/theme';
import { choose, resetChoices, useChoice, type Choice } from './choices';

const SIZES: [value: string, label: MessageKey][] = [
  ['', 'a11y.text.normal'],
  ['large', 'a11y.text.large'],
  ['larger', 'a11y.text.larger'],
];

/** `on`: what the switch looks like without a choice; `system`: the device asks for it, so it cannot be switched off here. */
function Switch({ name, value, label, on = false, system = false }: { name: Choice; value: string; label: MessageKey; on?: boolean; system?: boolean }) {
  const { t } = useI18n();
  const chosen = useChoice(name) === value;
  const hint = useId();
  return (
    <>
      <button
        type="button"
        role="switch"
        className="shortcut-switch"
        aria-checked={chosen !== on}
        aria-disabled={system || undefined}
        aria-describedby={system ? hint : undefined}
        onClick={() => !system && choose(name, chosen ? '' : value)}
      >
        {t(label)}
        <span className="switch-track" aria-hidden="true" />
      </button>
      {system ? (
        <p className="menu-hint" id={hint}>
          {t('a11y.system')}
        </p>
      ) : null}
    </>
  );
}

/** Accessibility panel (DESIGN "Accessibility choices", VIEW-24): the same seven choices as in the other apps, kept for all of them. */
export function A11yMenu({ config }: { config: AppConfig }) {
  const { t, lang } = useI18n();
  const theme = useLinkTheme();
  const size = useChoice('text') ?? '';
  const contrast = useMedia('(prefers-contrast: more)');
  const motion = useMedia('(prefers-reduced-motion: reduce)');
  const [open, setOpen] = useState(false);
  const [reset, setReset] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, root, button);
  return (
    <div className="menu-root" ref={root}>
      <button
        ref={button}
        type="button"
        className="header-control"
        aria-label={t('a11y.title')}
        title={t('a11y.title')}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <PersonStanding size={18} aria-hidden="true" />
        <span className="tool-label" aria-hidden="true">
          {t('a11y.title')}
        </span>
      </button>
      {open ? (
        <div className="menu a11y-menu" role="dialog" id={id} aria-labelledby={`${id}-title`} onClickCapture={() => setReset(false)}>
          <div className="shortcut-head">
            <h2 id={`${id}-title`} className="mode-explainer-title">
              {t('a11y.title')}
            </h2>
            <button
              type="button"
              className="sheet-close"
              aria-label={t('a11y.close')}
              onClick={() => {
                close();
                button.current?.focus();
              }}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <fieldset className="a11y-sizes">
            <legend>{t('a11y.text')}</legend>
            {SIZES.map(([value, label]) => (
              <label key={label}>
                <input type="radio" name={`${id}-text`} checked={size === value} onChange={() => choose('text', value)} />
                {t(label)}
              </label>
            ))}
          </fieldset>
          <Switch name="contrast" value="more" label="a11y.contrast" system={contrast} />
          <Switch name="motion" value="less" label="a11y.motion" system={motion} />
          <Switch name="links" value="underline" label="a11y.links" />
          <Switch name="focus" value="strong" label="a11y.focus" />
          <Switch name="view" value="text" label="a11y.view" />
          <Switch name="announce" value="off" label="a11y.announce" on />
          <div className="help-actions">
            <button
              type="button"
              className="btn-small"
              onClick={() => {
                resetChoices();
                setReset(true);
              }}
            >
              {t('a11y.reset')}
            </button>
            <a href={appUrl(config.webUrl + (lang === 'id' ? '/aksesibilitas/' : '/en/accessibility/'), theme, lang)}>{t('a11y.more')}</a>
          </div>
          <p className="menu-hint" role="status">
            {t(reset ? 'a11y.resetDone' : 'a11y.saved')}
          </p>
        </div>
      ) : null}
    </div>
  );
}
