import { Pencil, Send, Square, Volume2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import type { ConversationState } from './conversation-state';

export interface VoiceNotice {
  key: string;
  tone: 'info' | 'alert';
}

export interface VoicePanelProps {
  state: ConversationState;
  /** Text waiting in the review step with Send and Edit. */
  reviewText: string;
  /** Seconds left before the automatic send, or null when not armed. */
  autoSendIn: number | null;
  notice: VoiceNotice | null;
  textOnly: boolean;
  /** First-use notice that the browser may send the voice to its own provider. */
  noticeOpen: boolean;
  showStateLabel: boolean;
  canRepeat: boolean;
  /** The automatic intro was blocked by autoplay rules and can be played on a tap. */
  introPlayable?: boolean;
  onPlayIntro?: () => void;
  onReviewSend: () => void;
  onReviewEdit: () => void;
  onRepeat: () => void;
  onStopSpeaking: () => void;
  onNoticeContinue: () => void;
  onNoticeDismiss: () => void;
  noticeHeadingId: string;
}

/**
 * Voice status area above the composer: state label, the review step with Send and Edit,
 * the first-use notice, and the Play intro / Repeat / Stop controls. The living sphere
 * itself sits in the page above this dock and in the composer mic.
 */
export function VoicePanel({
  state,
  reviewText,
  autoSendIn,
  notice,
  textOnly,
  noticeOpen,
  showStateLabel,
  canRepeat,
  introPlayable = false,
  onPlayIntro,
  onReviewSend,
  onReviewEdit,
  onRepeat,
  onStopSpeaking,
  onNoticeContinue,
  onNoticeDismiss,
  noticeHeadingId,
}: VoicePanelProps) {
  const { t } = useTranslation();

  const stateKey =
    state === 'listening' || state === 'speaking' || state === 'paused'
      ? `talk.voice.state.${state}`
      : null;
  const independentControls =
    (state === 'idle' || state === 'paused' || state === 'error') && canRepeat;

  return (
    <div data-slot="voice-panel" data-voice-state={state} className="mb-2.5 flex flex-col gap-2.5">
      {noticeOpen ? (
        <section
          aria-labelledby={noticeHeadingId}
          data-slot="voice-first-use"
          className="rounded-card border border-line bg-surface px-4 py-4"
        >
          <h2 id={noticeHeadingId} className="text-h2 text-ink">
            {t('talk.voice.firstUse.title')}
          </h2>
          <p className="text-pretty-wrap mt-1.5 text-body text-muted">
            {t('talk.voice.firstUse.body')}
          </p>
          <div className="mt-3.5 flex flex-wrap gap-2.5">
            <Button type="button" onClick={onNoticeContinue} data-slot="voice-first-use-continue">
              {t('talk.voice.firstUse.continue')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={onNoticeDismiss}
              data-slot="voice-first-use-dismiss"
            >
              {t('talk.voice.firstUse.notNow')}
            </Button>
          </div>
        </section>
      ) : null}

      {state === 'review' && reviewText ? (
        <section
          aria-label={t('talk.voice.state.review')}
          data-slot="voice-review"
          className="rounded-card border border-line bg-surface px-4 py-3.5"
        >
          <h2 data-slot="voice-review-heading" className="text-h2 text-ink">
            {t('talk.voice.state.review')}
          </h2>
          <p className="mt-1 text-small text-muted">{t('talk.voice.reviewLabel')}</p>
          <p
            data-slot="voice-review-text"
            className="text-pretty-wrap mt-1 text-lead break-words whitespace-pre-wrap text-ink"
          >
            {reviewText}
          </p>
          {autoSendIn !== null ? (
            <p
              role="status"
              data-slot="voice-autosend"
              className="mt-2 text-small text-muted tabular-nums"
            >
              {t('talk.voice.autoSendIn', { count: autoSendIn })}
            </p>
          ) : null}
          <div className="mt-3.5 flex flex-wrap gap-2.5">
            <Button type="button" onClick={onReviewSend} data-slot="voice-send">
              <Send aria-hidden="true" className="size-[1.125rem]" strokeWidth={2} />
              {t('talk.send')}
            </Button>
            <Button type="button" variant="secondary" onClick={onReviewEdit} data-slot="voice-edit">
              <Pencil aria-hidden="true" className="size-[1.125rem]" strokeWidth={2} />
              {t('talk.voice.edit')}
            </Button>
          </div>
        </section>
      ) : null}

      {showStateLabel && stateKey ? (
        <p role="status" data-slot="voice-state" className="px-1 text-body text-muted">
          {t(stateKey)}
        </p>
      ) : null}

      {notice ? (
        <p
          role={notice.tone === 'alert' ? 'alert' : 'status'}
          data-slot="voice-notice"
          data-tone={notice.tone}
          className={
            notice.tone === 'alert'
              ? 'rounded-input bg-danger-bg px-3.5 py-2.5 text-small text-danger'
              : 'rounded-input bg-info-bg px-3.5 py-2.5 text-small text-info'
          }
        >
          {t(notice.key)}
        </p>
      ) : null}

      {textOnly ? (
        <p
          role="status"
          data-slot="voice-text-only"
          className="rounded-input bg-info-bg px-3.5 py-2.5 text-small text-info"
        >
          {t('talk.voice.textOnly')}
        </p>
      ) : null}

      {state === 'speaking' || independentControls || introPlayable ? (
        <div className="flex flex-wrap gap-2.5">
          {introPlayable ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onPlayIntro}
              data-slot="voice-intro-play"
              className="rounded-chip"
            >
              <Volume2 aria-hidden="true" className="size-[1.125rem]" strokeWidth={1.75} />
              {t('talk.voice.playIntro')}
            </Button>
          ) : null}
          {state === 'speaking' ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onStopSpeaking}
              data-slot="voice-stop"
              className="rounded-chip"
            >
              <Square aria-hidden="true" className="size-4" strokeWidth={2} />
              {t('talk.voice.stop')}
            </Button>
          ) : null}
          {independentControls ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onRepeat}
              data-slot="voice-repeat"
              className="rounded-chip"
            >
              <Volume2 aria-hidden="true" className="size-[1.125rem]" strokeWidth={1.75} />
              {t('talk.voice.repeat')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
