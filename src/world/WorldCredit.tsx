import { useI18n } from '../i18n/I18nProvider';

/** The credit that the licence of the map data asks for (LICENSE-street.md), wherever the data is shown. */
export function MapCredit() {
  const { t } = useI18n();
  return <a lang="en" href="https://www.openstreetmap.org/copyright">{t('world.credit')}</a>;
}

/** Beside the 3D view while the streets round the station show. */
export function WorldCredit() {
  return (
    <p className="world-credit">
      <MapCredit />
    </p>
  );
}
