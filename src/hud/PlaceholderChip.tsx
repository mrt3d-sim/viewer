import { Box } from 'lucide-react';
import { useI18n } from '../i18n/I18nProvider';

/** The station models did not load, so the boxes on screen are not the product. */
export function PlaceholderChip() {
  const { t } = useI18n();
  return (
    <p className="placeholder-chip">
      <Box size={16} aria-hidden="true" />
      {t('scene.placeholder')}
    </p>
  );
}
