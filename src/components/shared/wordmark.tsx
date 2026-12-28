import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

/** Plain text wordmark. No emblem, no icon. */
export function Wordmark() {
  const { t } = useTranslation();
  return (
    <Link to="/" aria-label={t('nav.home')} data-slot="wordmark" className="wordmark">
      <span lang="en">{t('app.name')}</span>
    </Link>
  );
}
