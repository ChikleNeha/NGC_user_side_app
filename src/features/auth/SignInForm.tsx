import { CircleAlert } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { ApiError, errorMessageKey } from '@/lib/api';
import { env } from '@/lib/device/env';
import { requestOtp, RoleNotAllowedError, verifyOtp } from './auth-api';
import { useAuth } from './auth-context';
import { getOrCreateDeviceId } from './device-id';

const DEFAULT_RESEND_SECONDS = 30;
const DEFAULT_EXPIRY_SECONDS = 300;
const RATE_LIMIT_FALLBACK_MS = 60_000;
const PHONE_PATTERN = /^[6-9]\d{9}$/;

interface FormError {
  key: string;
  params?: Record<string, string | number>;
  /** True when the message shows the live rate-limit countdown. */
  countdown?: boolean;
}

interface WebOtpCredential {
  code?: unknown;
}

type CredentialsWithOtp = CredentialsContainer & {
  get?: (options: {
    otp: { transport: 'sms' };
    signal: AbortSignal;
  }) => Promise<WebOtpCredential | null>;
};

function digitsOnly(value: string, maxLength: number): string {
  return value.replace(/\D/g, '').slice(0, maxLength);
}

/** Formats seconds as m:ss. */
function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.ceil(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

function formatPhoneDisplay(digits: string): string {
  return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
}

function attemptsRemaining(error: ApiError): number | null {
  const extra = error.problem as
    (typeof error.problem & { attempts_remaining?: unknown }) | undefined;
  return typeof extra?.attempts_remaining === 'number' && Number.isFinite(extra.attempts_remaining)
    ? extra.attempts_remaining
    : null;
}

type ErrorMode = 'request' | 'verify' | 'finish';

function errorFor(mode: ErrorMode, error: unknown): FormError {
  if (error instanceof RoleNotAllowedError) return { key: 'signin.errors.role' };
  if (!(error instanceof ApiError)) {
    return { key: mode === 'finish' ? 'signin.errors.finish' : 'errors.codes.UNKNOWN' };
  }
  if (error.status === 429) return { key: 'signin.errors.rateLimited', countdown: true };

  const code = error.code.toUpperCase();
  if (mode === 'verify') {
    if (code === 'OTP_EXPIRED' || code === 'CODE_EXPIRED') return { key: 'signin.errors.expired' };
    if (
      code === 'OTP_LOCKED' ||
      code === 'OTP_ATTEMPTS_EXCEEDED' ||
      code === 'OTP_ATTEMPT_LIMIT' ||
      error.status === 423
    ) {
      return { key: 'signin.errors.locked' };
    }
    if (
      code === 'OTP_INVALID' ||
      code === 'INVALID_OTP' ||
      code === 'OTP_MISMATCH' ||
      error.status === 400 ||
      error.status === 401 ||
      error.status === 422
    ) {
      const remaining = attemptsRemaining(error);
      if (remaining !== null && remaining > 0) {
        return { key: 'signin.errors.invalidWithAttempts', params: { count: remaining } };
      }
      return { key: 'signin.errors.invalid' };
    }
  }
  if (mode === 'request' && (error.status === 400 || error.status === 422)) {
    return { key: 'signin.errors.phone' };
  }
  return { key: errorMessageKey(error.code) };
}

export interface SignInFormProps {
  /** Called after the session is established and the citizen role is confirmed. */
  onSuccess?: () => void;
}

/**
 * Phone -> code flow. Reused by the /signin page and the mid-action sign-in dialog.
 * Phone and code stay in component memory only; nothing is written to browser storage.
 */
export function SignInForm({ onSuccess }: SignInFormProps) {
  const { t } = useTranslation();
  const { finishSignIn } = useAuth();

  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [phoneDigits, setPhoneDigits] = useState('');
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [keepSignedIn, setKeepSignedIn] = useState(false);
  const [busy, setBusy] = useState<'send' | 'resend' | 'verify' | null>(null);
  const [error, setError] = useState<FormError | null>(null);
  const [resendDeadline, setResendDeadline] = useState(0);
  const [codeDeadline, setCodeDeadline] = useState(0);
  const [rateLimitUntil, setRateLimitUntil] = useState(0);
  const [expired, setExpired] = useState(false);
  const [locked, setLocked] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const phoneRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  // Tick only while something is counting down. Every place that sets a deadline also
  // refreshes `now` in the same event, so the first paint is already accurate.
  useEffect(() => {
    if (step !== 'code' && rateLimitUntil <= now) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [step, resendDeadline, codeDeadline, rateLimitUntil, now]);

  // WebOTP: fills the code automatically where the browser supports it. Failure is silent.
  useEffect(() => {
    if (step !== 'code' || !challengeId) return;
    const credentials = (navigator as Navigator & { credentials?: CredentialsWithOtp }).credentials;
    if (!credentials || typeof credentials.get !== 'function') return;

    const controller = new AbortController();
    let active = true;
    try {
      void credentials
        .get({ otp: { transport: 'sms' }, signal: controller.signal })
        .then((credential) => {
          if (!active || !credential || typeof credential.code !== 'string') return;
          const next = digitsOnly(credential.code, 6);
          if (next) {
            setCode(next);
            setError(null);
          }
        })
        .catch(() => {});
    } catch {
      // WebOTP unavailable or blocked; manual entry and paste still work.
    }

    return () => {
      active = false;
      controller.abort();
    };
  }, [step, challengeId]);

  const resendLeft = Math.max(0, Math.ceil((resendDeadline - now) / 1000));
  const expiresLeft = Math.max(0, Math.ceil((codeDeadline - now) / 1000));
  const rateLeft = Math.max(0, Math.ceil((rateLimitUntil - now) / 1000));
  const rateLimited = rateLimitUntil > now;
  const codeExpired = step === 'code' && (expired || (codeDeadline > 0 && now >= codeDeadline));

  let shownError: FormError | null = error;
  if (step === 'code') {
    if (rateLimited && error?.countdown) {
      shownError = error;
    } else if (locked) {
      shownError = { key: 'signin.errors.locked' };
    } else if (codeExpired) {
      shownError = { key: 'signin.errors.expired' };
    }
  }
  if (shownError?.countdown && !rateLimited) shownError = null;

  const errorText = shownError
    ? shownError.countdown
      ? t(shownError.key, { time: formatCountdown(rateLeft) })
      : shownError.params
        ? t(shownError.key, shownError.params)
        : t(shownError.key)
    : '';
  const phoneInvalid = shownError?.key === 'signin.errors.phone';
  const codeInvalid =
    shownError !== null &&
    [
      'signin.errors.invalid',
      'signin.errors.invalidWithAttempts',
      'signin.errors.codeFormat',
    ].includes(shownError.key);

  async function sendCode(isResend: boolean) {
    if (busy || rateLimited) return;
    if (!PHONE_PATTERN.test(phoneDigits)) {
      setError({ key: 'signin.errors.phone' });
      phoneRef.current?.focus();
      return;
    }

    setBusy(isResend ? 'resend' : 'send');
    setError(null);
    try {
      const response = await requestOtp({ phone: `+91${phoneDigits}`, purpose: 'signin' });
      if (!response || typeof response.challenge_id !== 'string' || !response.challenge_id) {
        throw new Error('The code response did not include a challenge.');
      }
      const nowMs = Date.now();
      setChallengeId(response.challenge_id);
      setCode('');
      if (!isResend) setKeepSignedIn(false);
      setExpired(false);
      setLocked(false);
      setRateLimitUntil(0);
      setResendDeadline(
        nowMs +
          (typeof response.resend_after_seconds === 'number'
            ? response.resend_after_seconds
            : DEFAULT_RESEND_SECONDS) *
            1000,
      );
      setCodeDeadline(
        nowMs +
          (typeof response.expires_in_seconds === 'number'
            ? response.expires_in_seconds
            : DEFAULT_EXPIRY_SECONDS) *
            1000,
      );
      setNow(nowMs);
      setStep('code');
      setTimeout(() => codeRef.current?.focus(), 0);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 429) {
        setRateLimitUntil(Date.now() + (caught.retryAfterMs ?? RATE_LIMIT_FALLBACK_MS));
        setNow(Date.now());
      }
      setError(errorFor('request', caught));
    } finally {
      setBusy(null);
    }
  }

  async function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || rateLimited || codeExpired || locked || !challengeId) return;
    if (!/^\d{6}$/.test(code)) {
      setError({ key: 'signin.errors.codeFormat' });
      codeRef.current?.focus();
      return;
    }

    setBusy('verify');
    setError(null);
    try {
      await verifyOtp({
        challenge_id: challengeId,
        code,
        keep_signed_in: keepSignedIn,
        device_id: getOrCreateDeviceId(),
      });
    } catch (caught) {
      if (caught instanceof ApiError) {
        const mapped = errorFor('verify', caught);
        if (caught.status === 429) {
          setRateLimitUntil(Date.now() + (caught.retryAfterMs ?? RATE_LIMIT_FALLBACK_MS));
          setNow(Date.now());
        }
        if (mapped.key === 'signin.errors.expired') setExpired(true);
        if (mapped.key === 'signin.errors.locked') setLocked(true);
        setError(mapped);
      } else {
        setError(errorFor('verify', caught));
      }
      setBusy(null);
      return;
    }

    try {
      await finishSignIn(keepSignedIn);
      onSuccess?.();
    } catch (caught) {
      setError(errorFor('finish', caught));
    } finally {
      setBusy(null);
    }
  }

  function changeNumber() {
    setStep('phone');
    setChallengeId(null);
    setCode('');
    setError(null);
    setExpired(false);
    setLocked(false);
    setResendDeadline(0);
    setCodeDeadline(0);
    setTimeout(() => phoneRef.current?.focus(), 0);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (step === 'phone') {
      event.preventDefault();
      void sendCode(false);
    } else {
      void verifyCode(event);
    }
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      className="flex flex-col gap-5"
      data-slot="signin-form"
    >
      {errorText ? (
        <div
          role="alert"
          data-slot="signin-error"
          className="flex items-start gap-2.5 rounded-input bg-danger-bg px-4 py-3 text-body text-danger"
        >
          <CircleAlert aria-hidden="true" className="mt-1 size-5 shrink-0" strokeWidth={2} />
          <p>{errorText}</p>
        </div>
      ) : null}

      {step === 'phone' ? (
        <>
          <Field
            label={t('signin.phoneLabel')}
            htmlFor="signin-phone"
            hint={t('signin.phoneHint')}
            hintId="signin-phone-hint"
          >
            <div className="flex min-h-12 w-full items-stretch overflow-hidden rounded-input border border-line bg-surface transition-[border-color] duration-150 ease-out focus-within:border-link focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-link has-[[aria-invalid=true]]:border-danger">
              <span
                aria-hidden="true"
                className="flex items-center border-r border-line bg-paper px-3.5 text-body font-semibold text-ink select-none sm:px-4"
              >
                +91
              </span>
              <input
                ref={phoneRef}
                id="signin-phone"
                name="phone"
                type="tel"
                inputMode="numeric"
                autoComplete="tel-national"
                enterKeyHint="send"
                pattern="[0-9]*"
                maxLength={10}
                value={phoneDigits}
                onChange={(event) => {
                  setPhoneDigits(digitsOnly(event.target.value, 10));
                  if (phoneInvalid) setError(null);
                }}
                aria-invalid={phoneInvalid}
                aria-describedby="signin-phone-hint"
                placeholder="98765 43210"
                className="min-h-12 min-w-0 flex-1 bg-transparent px-3.5 py-2.5 text-body tracking-wide text-ink tabular-nums placeholder:tracking-normal placeholder:text-muted/70 focus:outline-none sm:px-4"
              />
            </div>
          </Field>
          <Button
            type="submit"
            size="lg"
            className="w-full"
            disabled={busy !== null || rateLimited}
          >
            {busy === 'send' ? t('signin.sending') : t('signin.sendCode')}
          </Button>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <p className="text-small text-muted">
              {t('signin.codeSentTo')}{' '}
              <span className="font-semibold whitespace-nowrap text-ink tabular-nums">
                {formatPhoneDisplay(phoneDigits)}
              </span>
            </p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="px-0 underline decoration-ink/35 underline-offset-4 hover:bg-transparent"
              onClick={changeNumber}
              disabled={busy === 'verify'}
            >
              {t('signin.changeNumber')}
            </Button>
          </div>

          <Field
            label={t('signin.codeLabel')}
            htmlFor="signin-code"
            hint={t(env.useMocks ? 'signin.demoCodeHint' : 'signin.codeHint')}
            hintId="signin-code-hint"
          >
            <Input
              ref={codeRef}
              id="signin-code"
              name="code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              enterKeyHint="done"
              pattern="[0-9]*"
              maxLength={6}
              value={code}
              onChange={(event) => {
                setCode(digitsOnly(event.target.value, 6));
                if (error && !locked && !codeExpired) setError(null);
              }}
              aria-invalid={codeInvalid}
              aria-describedby="signin-code-hint"
              disabled={locked || codeExpired}
              className="min-h-14 text-center text-h2 tracking-[0.32em] tabular-nums placeholder:tracking-normal"
            />
          </Field>

          <p role="status" className="text-small text-muted">
            {t('signin.codeSentNotice')}
          </p>

          <p className="text-small text-muted tabular-nums">
            {codeExpired
              ? t('signin.codeExpiredShort')
              : t('signin.expiresIn', { time: formatCountdown(expiresLeft) })}
          </p>

          <label className="inline-flex min-h-12 cursor-pointer items-center gap-3 self-start text-body text-ink">
            <input
              type="checkbox"
              name="keep-signed-in"
              checked={keepSignedIn}
              onChange={(event) => setKeepSignedIn(event.target.checked)}
              className="size-6 shrink-0 cursor-pointer accent-ink"
            />
            <span>{t('signin.keepSignedIn')}</span>
          </label>

          <Button
            type="submit"
            size="lg"
            className="w-full"
            disabled={busy !== null || rateLimited || codeExpired || locked || code.length !== 6}
          >
            {busy === 'verify' ? t('signin.verifying') : t('signin.verify')}
          </Button>

          <div className="flex justify-center">
            <Button
              type="button"
              variant="secondary"
              onClick={() => void sendCode(true)}
              disabled={busy !== null || rateLimited || resendLeft > 0}
              className="tabular-nums"
            >
              {busy === 'resend'
                ? t('signin.resending')
                : resendLeft > 0
                  ? t('signin.resendIn', { time: formatCountdown(resendLeft) })
                  : t('signin.resend')}
            </Button>
          </div>
        </>
      )}
    </form>
  );
}
