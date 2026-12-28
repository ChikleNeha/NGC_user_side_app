import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router';
import { useAuth } from './auth-context';
import { SignInForm } from './SignInForm';

function safeReturnPath(value: unknown): string {
  if (typeof value !== 'string') return '/';
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/signin')) return '/';
  return value;
}

export function SignInPage() {
  const { t } = useTranslation();
  const { status } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as { from?: unknown } | null;
  const returnTo = safeReturnPath(state?.from);

  // Already signed in: no need to show the form again.
  useEffect(() => {
    if (status === 'authenticated') navigate(returnTo, { replace: true });
  }, [navigate, returnTo, status]);

  if (status === 'authenticated' || status === 'checking') {
    return (
      <div className="mx-auto w-full max-w-[26rem] px-4 py-16 sm:px-6">
        <p role="status" className="text-body text-muted">
          {t('states.loading')}
        </p>
      </div>
    );
  }

  return (
    <div
      data-slot="signin-page"
      className="mx-auto flex min-h-[calc(100dvh-11rem)] w-full max-w-[26rem] flex-col justify-center px-4 py-10 sm:px-6 md:min-h-[calc(100dvh-8rem)] md:py-14"
    >
      <h1 className="text-display text-balance text-ink">{t('signin.heading')}</h1>
      <p className="text-pretty-wrap mt-4 text-body text-muted">{t('signin.intro')}</p>
      <div className="mt-8">
        <SignInForm onSuccess={() => navigate(returnTo, { replace: true })} />
      </div>
    </div>
  );
}
