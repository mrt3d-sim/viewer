import { RotateCw, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { choose } from '../a11y/choices';
import { useI18n, type MessageKey } from '../i18n/I18nProvider';

interface Props {
  titleKey: MessageKey;
  bodyKey: MessageKey;
  /** What the button does; without it the page is loaded again. */
  onRetry?: () => void;
  /** Another way out, beside the button. */
  children?: ReactNode;
}

/** The way on without the 3D view (VIEW-24). */
export function AsText() {
  const { t } = useI18n();
  return (
    <button type="button" className="btn-small error-panel-text" onClick={() => choose('view', 'text')}>
      {t('error.scene.text')}
    </button>
  );
}

export function ErrorPanel({ titleKey, bodyKey, onRetry, children }: Props) {
  const { t } = useI18n();
  return (
    <div className="error-panel" role="alert">
      <TriangleAlert size={24} aria-hidden="true" className="error-panel-icon" />
      <h2>{t(titleKey)}</h2>
      <p>{t(bodyKey)}</p>
      <button type="button" className="error-panel-reload" onClick={onRetry ?? (() => window.location.reload())}>
        <RotateCw size={16} aria-hidden="true" />
        {t(onRetry ? 'error.retry' : 'error.reload')}
      </button>
      {children}
    </div>
  );
}
