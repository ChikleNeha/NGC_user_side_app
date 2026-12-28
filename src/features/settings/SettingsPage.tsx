import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, CircleAlert, History, LogOut, RotateCw } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { listSessions, revokeSession, type AuthSessionsResponse } from '@/features/auth/auth-api';
import { useAuth } from '@/features/auth/auth-context';
import { updatePreferences } from '@/features/settings/settings-api';
import {
  MAX_SCAN_INTERVAL_MS,
  MIN_SCAN_INTERVAL_MS,
  SCAN_INTERVAL_STEP_MS,
  useAccessibility,
} from '@/lib/device/accessibility';
import { usePreferences } from '@/lib/device/preferences';
import { formatDateTime, isLanguage, LANGUAGE_ENDONYMS, type Language } from '@/lib/i18n';
import { features } from '@/lib/features';
import { cn } from '@/lib/utils';
import { DataRequestDialog } from './DataRequestDialog';
import { SettingsCard, SettingsRow } from './settings-card';
import { useSaveStatus } from './use-save-status';

const LANGUAGE_ORDER: readonly Language[] = ['en', 'mr', 'hi'];
const LANGUAGE_LABELS: Record<Language, string> = { en: 'EN', mr: 'मराठी', hi: 'हिन्दी' };
const SETTINGS_QUERY_KEY = ['auth', 'sessions'] as const;

const compactButtonClass = 'w-full sm:w-auto';

interface ToggleRowProps {
  id: string;
  title: string;
  description: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
}

function ToggleRow({ id, title, description, checked, onCheckedChange, disabled }: ToggleRowProps) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p id={`${id}-label`} className="text-body font-semibold break-words text-ink">
          {title}
        </p>
        <p id={`${id}-description`} className="text-pretty-wrap mt-1 text-small text-muted">
          {description}
        </p>
      </div>
      <Switch
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-description`}
      />
    </div>
  );
}

function formatSessionDate(value: string | undefined | null, language: Language): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return formatDateTime(date, language);
}

export function SettingsPage() {
  const { t, i18n } = useTranslation();
  const language = isLanguage(i18n.language) ? i18n.language : 'en';
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { status, user, requireAuth, withAuthRetry, signOut } = useAuth();

  const appLanguage = usePreferences((state) => state.language);
  const setAppLanguage = usePreferences((state) => state.setLanguage);

  const languageSave = useSaveStatus();
  const messagesSave = useSaveStatus();
  const accessibilitySave = useSaveStatus();
  const devicesSave = useSaveStatus();

  const [discreet, setDiscreet] = useState(true);
  const [hydratedUserId, setHydratedUserId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revokeError, setRevokeError] = useState(false);
  const [requestOpen, setRequestOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState(false);

  const largerText = useAccessibility((state) => state.largerText);
  const switchScanning = useAccessibility((state) => state.switchScanning);
  const spokenReplies = useAccessibility((state) => state.spokenReplies);
  const reduceEffects = useAccessibility((state) => state.reduceEffects);
  const scanIntervalMs = useAccessibility((state) => state.scanIntervalMs);
  const setLargerText = useAccessibility((state) => state.setLargerText);
  const setSwitchScanning = useAccessibility((state) => state.setSwitchScanning);
  const setSpokenReplies = useAccessibility((state) => state.setSpokenReplies);
  const setReduceEffects = useAccessibility((state) => state.setReduceEffects);
  const setScanIntervalMs = useAccessibility((state) => state.setScanIntervalMs);

  // Use the server preference as the starting value when /auth/me happens to include it.
  // Only once per account id during this mount: a 401 mid-save re-signs the same citizen
  // in, and that fresh /auth/me read must not overwrite the change that is still saving.
  if (user && hydratedUserId !== user.id) {
    setHydratedUserId(user.id);
    if (typeof user.discreet_messages === 'boolean') setDiscreet(user.discreet_messages);
  }

  const sessionsQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEY,
    queryFn: () => withAuthRetry(() => listSessions()),
    enabled: status === 'authenticated',
    retry: false,
    staleTime: 0,
  });

  async function changeLanguage(next: Language) {
    if (next === appLanguage) return;
    const previous = appLanguage;
    // The store is the single source of truth for the selection, so the top-bar
    // switch, a rollback and a different server answer all move the segmented control.
    setAppLanguage(next);
    languageSave.begin();
    try {
      if (status === 'authenticated') {
        const saved = await withAuthRetry(() => updatePreferences({ language: next }));
        if (isLanguage(saved?.language) && saved.language !== next) {
          setAppLanguage(saved.language);
        }
      }
      languageSave.succeed();
    } catch {
      setAppLanguage(previous);
      languageSave.fail();
    }
  }

  async function changeDiscreet(next: boolean) {
    const previous = discreet;
    setDiscreet(next);
    messagesSave.begin();
    try {
      const saved = await withAuthRetry(() => updatePreferences({ discreet_messages: next }));
      if (typeof saved?.discreet_messages === 'boolean') setDiscreet(saved.discreet_messages);
      messagesSave.succeed();
    } catch {
      setDiscreet(previous);
      messagesSave.fail();
    }
  }

  function changeAccessibilityFlag(setter: (value: boolean) => void, value: boolean) {
    setter(value);
    accessibilitySave.succeed();
  }

  function changeScanInterval(deltaMs: number) {
    const next = Math.min(
      MAX_SCAN_INTERVAL_MS,
      Math.max(MIN_SCAN_INTERVAL_MS, scanIntervalMs + deltaMs),
    );
    if (next === scanIntervalMs) return;
    setScanIntervalMs(next);
    accessibilitySave.succeed();
  }

  async function handleRevoke(sessionId: string) {
    if (revokingId) return;
    setRevokingId(sessionId);
    setRevokeError(false);
    devicesSave.begin();
    try {
      await withAuthRetry(() => revokeSession(sessionId));
      queryClient.setQueryData<AuthSessionsResponse>(SETTINGS_QUERY_KEY, (current) =>
        current
          ? { ...current, sessions: current.sessions.filter((item) => item.id !== sessionId) }
          : current,
      );
      devicesSave.succeed();
    } catch {
      devicesSave.reset();
      setRevokeError(true);
    } finally {
      setRevokingId(null);
    }
  }

  async function startDataRequest() {
    if (status === 'authenticated') {
      setRequestOpen(true);
      return;
    }
    const signedIn = await requireAuth();
    if (signedIn) setRequestOpen(true);
  }

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutError(false);
    try {
      await signOut();
      navigate('/', { replace: true });
    } catch {
      setSignOutError(true);
      setSigningOut(false);
    }
  }

  const sessions = sessionsQuery.data?.sessions ?? [];
  const hasOtherSessions = sessions.some((item) => !item.current);
  const canGoFaster = scanIntervalMs > MIN_SCAN_INTERVAL_MS;
  const canGoSlower = scanIntervalMs < MAX_SCAN_INTERVAL_MS;

  return (
    <div data-slot="settings-page" className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 md:py-12">
      <h1 className="text-h1 text-ink">{t('settings.heading')}</h1>

      <div className="mt-6 flex flex-col gap-5">
        {status === 'authenticated' && user?.phone ? (
          <SettingsCard title={t('settings.sections.account')}>
            <SettingsRow>
              <p id="account-phone-label" className="text-body font-semibold text-ink">
                {t('settings.account.phone')}
              </p>
              <p
                aria-labelledby="account-phone-label"
                data-slot="account-phone"
                className="mt-1 text-body break-all text-ink tabular-nums"
              >
                {user.phone}
              </p>
              <p className="text-pretty-wrap mt-1 text-small text-muted">
                {t('settings.account.phoneHint')}
              </p>
            </SettingsRow>
          </SettingsCard>
        ) : null}

        <SettingsCard title={t('settings.sections.language')} saveState={languageSave.state}>
          <SettingsRow className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p id="language-label" className="text-body font-semibold text-ink">
                {t('settings.language.label')}
              </p>
              <p id="language-description" className="text-pretty-wrap mt-1 text-small text-muted">
                {t('settings.language.description')}
              </p>
            </div>
            <div
              role="group"
              aria-labelledby="language-label"
              data-slot="settings-language"
              className="flex w-full shrink-0 items-center gap-1 rounded-chip border border-line bg-paper p-1 sm:w-auto"
            >
              {LANGUAGE_ORDER.map((code) => {
                const active = code === appLanguage;
                return (
                  <button
                    key={code}
                    type="button"
                    lang={code}
                    aria-pressed={active}
                    aria-label={LANGUAGE_ENDONYMS[code]}
                    onClick={() => void changeLanguage(code)}
                    disabled={languageSave.state === 'saving'}
                    className={cn(
                      'inline-flex min-h-12 min-w-0 flex-1 cursor-pointer items-center justify-center rounded-chip px-2 text-body transition-[background-color,color] duration-200 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link disabled:cursor-not-allowed sm:flex-none sm:px-3',
                      active
                        ? 'bg-ink font-semibold text-white'
                        : 'text-muted hover:bg-surface hover:text-ink',
                    )}
                  >
                    {LANGUAGE_LABELS[code]}
                  </button>
                );
              })}
            </div>
          </SettingsRow>
        </SettingsCard>

        <SettingsCard title={t('settings.sections.messages')} saveState={messagesSave.state}>
          <SettingsRow>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p id="discreet-label" className="text-body font-semibold break-words text-ink">
                  {t('settings.messages.title')}
                </p>
                <p
                  id="discreet-description"
                  className="text-pretty-wrap mt-1 text-small text-muted"
                >
                  {t('settings.messages.description')}
                </p>
              </div>
              <Switch
                checked={discreet}
                onCheckedChange={(next) => void changeDiscreet(next)}
                disabled={messagesSave.state === 'saving'}
                aria-labelledby="discreet-label"
                aria-describedby="discreet-description"
              />
            </div>
            <p className="text-pretty-wrap mt-3 text-small font-semibold text-ink">
              {t('settings.messages.sensitiveNote')}
            </p>
          </SettingsRow>
        </SettingsCard>

        <SettingsCard
          title={t('settings.sections.accessibility')}
          saveState={accessibilitySave.state}
        >
          <SettingsRow>
            <ToggleRow
              id="larger-text"
              title={t('settings.accessibility.largerText')}
              description={t('settings.accessibility.largerTextDescription')}
              checked={largerText}
              onCheckedChange={(next) => changeAccessibilityFlag(setLargerText, next)}
            />
          </SettingsRow>
          <SettingsRow>
            <ToggleRow
              id="switch-scanning"
              title={t('settings.accessibility.switchScanning')}
              description={t('settings.accessibility.switchScanningDescription')}
              checked={switchScanning}
              onCheckedChange={(next) => changeAccessibilityFlag(setSwitchScanning, next)}
            />
          </SettingsRow>
          {switchScanning ? (
            <SettingsRow>
              <p id="scan-speed-label" className="text-body font-semibold text-ink">
                {t('settings.accessibility.scanSpeed')}
              </p>
              <p
                id="scan-speed-value"
                aria-live="polite"
                data-slot="scan-speed-value"
                className="mt-1 text-small text-muted tabular-nums"
              >
                {t('settings.accessibility.scanEvery', {
                  seconds: (scanIntervalMs / 1000).toFixed(1),
                })}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => changeScanInterval(-SCAN_INTERVAL_STEP_MS)}
                  disabled={!canGoFaster}
                  aria-describedby="scan-speed-value"
                >
                  {t('settings.accessibility.faster')}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => changeScanInterval(SCAN_INTERVAL_STEP_MS)}
                  disabled={!canGoSlower}
                  aria-describedby="scan-speed-value"
                >
                  {t('settings.accessibility.slower')}
                </Button>
              </div>
            </SettingsRow>
          ) : null}
          <SettingsRow>
            <ToggleRow
              id="spoken-replies"
              title={t('settings.accessibility.spokenReplies')}
              description={t('settings.accessibility.spokenRepliesDescription')}
              checked={spokenReplies}
              onCheckedChange={(next) => changeAccessibilityFlag(setSpokenReplies, next)}
            />
          </SettingsRow>
          <SettingsRow>
            <ToggleRow
              id="reduce-effects"
              title={t('settings.accessibility.reduceEffects')}
              description={t('settings.accessibility.reduceEffectsDescription')}
              checked={reduceEffects}
              onCheckedChange={(next) => changeAccessibilityFlag(setReduceEffects, next)}
            />
          </SettingsRow>
          <SettingsRow className="py-3.5">
            <p className="text-small text-muted">{t('settings.accessibility.deviceNote')}</p>
          </SettingsRow>
        </SettingsCard>

        <SettingsCard title={t('settings.sections.devices')} saveState={devicesSave.state}>
          {status === 'checking' ? (
            <SettingsRow>
              <span className="sr-only">{t('settings.devices.loading')}</span>
              <Skeleton className="h-12 w-full" />
            </SettingsRow>
          ) : null}

          {status === 'anonymous' ? (
            <SettingsRow>
              <p className="text-body font-semibold text-ink">
                {t('settings.devices.signedOutTitle')}
              </p>
              <p className="text-pretty-wrap mt-1 text-small text-muted">
                {t('settings.devices.signedOutBody')}
              </p>
              <Button
                variant="secondary"
                size="sm"
                className="mt-4"
                onClick={() => void requireAuth()}
              >
                {t('settings.signIn')}
              </Button>
            </SettingsRow>
          ) : null}

          {status === 'authenticated' && sessionsQuery.isPending ? (
            <SettingsRow>
              <span className="sr-only" role="status">
                {t('settings.devices.loading')}
              </span>
              <Skeleton className="h-12 w-full" />
            </SettingsRow>
          ) : null}

          {status === 'authenticated' && sessionsQuery.isError && !sessionsQuery.data ? (
            <SettingsRow>
              <div role="alert" className="flex items-start gap-2.5 text-body text-danger">
                <CircleAlert aria-hidden="true" className="mt-1 size-5 shrink-0" strokeWidth={2} />
                <p>{t('settings.devices.loadError')}</p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                className="mt-3"
                onClick={() => void sessionsQuery.refetch()}
              >
                <RotateCw aria-hidden="true" className="size-4" />
                {t('settings.devices.retry')}
              </Button>
            </SettingsRow>
          ) : null}

          {status === 'authenticated' && sessionsQuery.data && sessions.length === 0 ? (
            <SettingsRow>
              <p className="text-body text-muted">{t('settings.devices.empty')}</p>
            </SettingsRow>
          ) : null}

          {status === 'authenticated' && sessionsQuery.data && sessions.length > 0 ? (
            <>
              {sessions.map((session) => {
                const when = formatSessionDate(session.created_at, language);
                return (
                  <SettingsRow key={session.id}>
                    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
                      <div className="min-w-0 flex-1 basis-48">
                        <p className="text-body font-semibold text-ink">
                          {session.current
                            ? t('settings.devices.thisDevice')
                            : t('settings.devices.otherDevice')}
                        </p>
                        {when ? (
                          <p className="mt-0.5 text-small text-muted tabular-nums">
                            {t('settings.devices.signedInOn', { date: when })}
                          </p>
                        ) : null}
                      </div>
                      {session.current ? (
                        <span className="inline-flex min-h-8 items-center rounded-chip bg-success-bg px-3 text-small font-semibold text-success">
                          {t('settings.devices.current')}
                        </span>
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => void handleRevoke(session.id)}
                          disabled={revokingId !== null}
                          aria-label={`${t('settings.devices.revoke')} — ${t('settings.devices.otherDevice')}${when ? `, ${when}` : ''}`}
                        >
                          {revokingId === session.id
                            ? t('settings.devices.revoking')
                            : t('settings.devices.revoke')}
                        </Button>
                      )}
                    </div>
                  </SettingsRow>
                );
              })}
              {!hasOtherSessions ? (
                <SettingsRow className="py-3.5">
                  <p className="text-small text-muted">{t('settings.devices.onlyThis')}</p>
                </SettingsRow>
              ) : null}
            </>
          ) : null}

          {revokeError ? (
            <SettingsRow>
              <p role="alert" className="text-small font-semibold text-danger">
                {t('settings.devices.revokeError')}
              </p>
            </SettingsRow>
          ) : null}
        </SettingsCard>

        <SettingsCard title={t('settings.sections.data')}>
          <SettingsRow className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-body font-semibold text-ink">{t('settings.data.title')}</p>
              <p className="text-pretty-wrap mt-1 text-small text-muted">
                {t('settings.data.description')}
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              className={compactButtonClass}
              onClick={() => void startDataRequest()}
            >
              {t('settings.data.action')}
            </Button>
          </SettingsRow>
        </SettingsCard>

        <SettingsCard title={t('settings.sections.more')}>
          {features.history ? (
            <Link
              to="/history"
              className="flex min-h-16 items-center justify-between gap-4 px-5 py-4 transition-colors duration-150 ease-out hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-link sm:px-6"
            >
              <span className="flex min-w-0 items-center gap-3">
                <History
                  aria-hidden="true"
                  className="size-5 shrink-0 text-muted"
                  strokeWidth={1.75}
                />
                <span className="min-w-0">
                  <span className="block text-body font-semibold text-ink">
                    {t('settings.more.history')}
                  </span>
                  <span className="block text-small text-muted">
                    {t('settings.more.historyDescription')}
                  </span>
                </span>
              </span>
              <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-muted" />
            </Link>
          ) : null}

          {status === 'authenticated' ? (
            <div>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                disabled={signingOut}
                className="flex min-h-16 w-full cursor-pointer items-center gap-3 px-5 py-4 text-left text-body font-semibold text-danger transition-colors duration-150 ease-out hover:bg-danger-bg/50 focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-link disabled:cursor-not-allowed disabled:opacity-60 sm:px-6"
              >
                <LogOut aria-hidden="true" className="size-5 shrink-0" strokeWidth={1.75} />
                <span>
                  {signingOut ? t('settings.more.signingOut') : t('settings.more.signOut')}
                </span>
              </button>
              {signOutError ? (
                <p role="alert" className="px-5 pb-4 text-small font-semibold text-danger sm:px-6">
                  {t('settings.more.signOutError')}
                </p>
              ) : null}
            </div>
          ) : null}
        </SettingsCard>
      </div>

      {requestOpen ? (
        <DataRequestDialog open onOpenChange={(open) => setRequestOpen(open)} />
      ) : null}
    </div>
  );
}
