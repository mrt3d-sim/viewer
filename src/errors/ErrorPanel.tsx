import { RotateCw, TriangleAlert } from 'lucide-react';
import { useI18n, type MessageKey } from '../i18n/I18nProvider';

export function ErrorPanel({ titleKey, bodyKey }: { titleKey: MessageKey; bodyKey: MessageKey }) {
  const { t } = useI18n();
  return (
    <div className="error-panel" role="alert">
      <TriangleAlert size={24} aria-hidden="true" className="error-panel-icon" />
      <h2>{t(titleKey)}</h2>
      <p>{t(bodyKey)}</p>
      <button type="button" className="error-panel-reload" onClick={() => window.location.reload()}>
        <RotateCw size={16} aria-hidden="true" />
        {t('error.reload')}
      </button>
    </div>
  );
}
