import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';

export function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <section
      data-slot="not-found"
      className="mx-auto flex w-full max-w-3xl flex-col items-start px-4 pt-14 pb-12 sm:px-6 md:pt-24"
    >
      <h1 className="text-display text-balance text-ink">{t('notFound.heading')}</h1>
      <p className="text-pretty-wrap mt-4 max-w-[34rem] text-lead text-muted">
        {t('notFound.body')}
      </p>
      <Button asChild className="mt-8">
        <Link to="/">{t('notFound.action')}</Link>
      </Button>
    </section>
  );
}
