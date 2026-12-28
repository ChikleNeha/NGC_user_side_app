import { useTranslation } from 'react-i18next';
import { PagePlaceholder } from '@/components/shared/page-placeholder';

/** Placeholder for Phase 1. History arrives in a later phase. */
export function HistoryPage() {
  const { t } = useTranslation();
  return <PagePlaceholder title={t('pages.history.title')} body={t('pages.history.body')} />;
}
