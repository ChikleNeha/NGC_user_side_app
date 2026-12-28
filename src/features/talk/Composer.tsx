import { ArrowUp, LoaderCircle, Mic } from 'lucide-react';
import {
  useEffect,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { MAX_MESSAGE_LENGTH } from './pending-message';

export interface ComposerMic {
  /** Accessible name: "Speak your complaint" or "Stop listening". */
  label: string;
  listening: boolean;
  disabled?: boolean;
  onPress: () => void;
}

export interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  busy: boolean;
  offline: boolean;
  blocked?: boolean;
  errorText: string;
  errorIsCountdown?: boolean;
  /** Voice status, review step and notices shown above the pill. */
  voiceSlot?: ReactNode;
  /** Hidden entirely when the browser has no speech recognition. */
  mic?: ComposerMic | null;
  /** True while the keyboard is open (the field has focus); the sphere shrinks to 96 px. */
  onFocus?: () => void;
  onBlur?: () => void;
}

/**
 * Pinned composer: a rounded pill with an expanding text field and a round send button.
 * No attach or camera control: the message endpoint has no attachment field.
 */
export function Composer({
  value,
  onChange,
  onSend,
  inputRef,
  busy,
  offline,
  blocked = false,
  errorText,
  errorIsCountdown = false,
  voiceSlot,
  mic = null,
  onFocus,
  onBlur,
}: ComposerProps) {
  const { t } = useTranslation();

  useEffect(() => {
    const field = inputRef.current;
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = `${Math.min(field.scrollHeight, 144)}px`;
  }, [value, inputRef]);

  function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (busy || offline || blocked) return;
    onSend();
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  }

  const showCounter = value.length > MAX_MESSAGE_LENGTH - 400;
  const describedBy = errorText ? 'composer-error' : undefined;

  return (
    <div
      data-slot="composer-dock"
      className="fixed inset-x-0 bottom-[calc(3.0625rem+env(safe-area-inset-bottom,0px))] z-20 bg-paper px-3 pb-2 sm:px-4 md:bottom-0 md:pb-4 md:pb-[calc(1rem+env(safe-area-inset-bottom,0px))]"
    >
      <div className="mx-auto w-full max-w-[640px]">
        {voiceSlot}
        <div aria-live="polite" className="min-h-0">
          {errorText ? (
            <p
              id="composer-error"
              role={errorIsCountdown ? 'status' : 'alert'}
              data-slot="composer-error"
              className="mb-2.5 rounded-input bg-danger-bg px-3.5 py-2.5 text-small text-danger"
            >
              {errorText}
            </p>
          ) : null}
        </div>

        <form noValidate onSubmit={submit} data-slot="composer">
          <div className="flex items-end gap-1.5 rounded-[32px] border border-line/85 bg-surface p-1.5 pr-1.5 pl-5 shadow-float transition-[border-color] duration-150 ease-out focus-within:border-link focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-link">
            <label htmlFor="talk-composer" className="sr-only">
              {t('talk.composerLabel')}
            </label>
            <textarea
              ref={inputRef}
              id="talk-composer"
              data-slot="composer-input"
              rows={1}
              value={value}
              maxLength={MAX_MESSAGE_LENGTH}
              onChange={(event) => onChange(event.target.value)}
              onKeyDown={onKeyDown}
              onFocus={onFocus}
              onBlur={onBlur}
              placeholder={t('talk.composerPlaceholder')}
              enterKeyHint="send"
              autoComplete="off"
              disabled={busy}
              aria-describedby={describedBy}
              className="max-h-36 min-h-12 min-w-0 flex-1 resize-none bg-transparent py-2.5 text-body text-ink placeholder:text-muted focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            />
            {mic ? (
              <Button
                type="button"
                size="icon"
                variant={mic.listening ? 'hero' : 'secondary'}
                aria-label={mic.label}
                aria-pressed={mic.listening}
                data-slot="mic-button"
                data-listening={mic.listening ? 'true' : 'false'}
                onClick={mic.onPress}
                disabled={mic.disabled}
                className="size-12 shrink-0 rounded-chip"
              >
                <Mic aria-hidden="true" className="size-5" strokeWidth={1.9} />
              </Button>
            ) : null}
            <Button
              type="submit"
              size="icon"
              aria-label={t('talk.send')}
              data-slot="composer-send"
              className="size-12 shrink-0 rounded-chip"
              disabled={busy || offline || blocked || value.trim().length === 0}
            >
              {busy ? (
                <LoaderCircle aria-hidden="true" className="size-5 motion-safe:animate-spin" />
              ) : (
                <ArrowUp aria-hidden="true" className="size-5" strokeWidth={2.25} />
              )}
            </Button>
          </div>
          {showCounter ? (
            <p className="mt-1.5 pr-2 text-right text-small text-muted tabular-nums">
              {t('talk.characterCount', { count: value.length, max: MAX_MESSAGE_LENGTH })}
            </p>
          ) : null}
        </form>
      </div>
    </div>
  );
}
