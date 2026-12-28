import { useQuery, useQueryClient } from '@tanstack/react-query';
import { UserRound } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  complaintQueryKey,
  getComplaintDetail,
  type ComplaintDetail,
} from '@/features/complaints/complaints-api';
import { useAuth } from '@/features/auth/auth-context';
import { ApiError } from '@/lib/api';
import { useAccessibility, useReduceEffects } from '@/lib/device/accessibility';
import { isLanguage, type Language } from '@/lib/i18n';
import type { RecognitionErrorType, RecognitionStopReason } from '@/lib/speech/recognizer';
import { speechLocale } from '@/lib/speech/language';
import { voiceLevel } from '@/lib/speech/level';
import { speech, type SpeechOutcome } from '@/lib/speech/tts';
import {
  hasSeenVoiceNotice,
  markVoiceNoticeSeen,
  useSpeechRecognition,
} from '@/lib/speech/use-speech-recognition';
import { AssistantText } from './assistant-text';
import { useTalkQuickActions } from './quick-actions';
import { Composer } from './Composer';
import { ConfirmationCard } from './ConfirmationCard';
import type { ConversationState } from './conversation-state';
import { DraftPanel } from './DraftPanel';
import {
  clearPendingMessage,
  MAX_MESSAGE_LENGTH,
  readPendingMessage,
  writePendingMessage,
} from './pending-message';
import { Receipt } from './Receipt';
import { AssistantReply, TranscriptWords, WordRise } from './typography-motion';
import { VoiceSphere } from './VoiceSphere';
import { sphereStateFor, useSphereQuality } from './voice-sphere-quality';
import {
  decideConfirmation,
  sendAssistantMessage,
  type AssistantDraft,
  type AssistantState,
  type PendingConfirmation,
} from './talk-api';
import {
  isExpiredConfirmationError,
  isRateLimitError,
  sendErrorFor,
  type TalkError,
} from './talk-errors';
import { useOnlineStatus } from './use-online';
import { VoicePanel } from './VoicePanel';

interface Turn {
  id: string;
  user: string;
  reply: string;
  suggestions: string[];
}

interface ConfirmationState {
  item: PendingConfirmation;
  expired: boolean;
  error: TalkError | null;
}

interface LastUtterance {
  text: string;
  language: Language;
  sensitive: boolean;
}

type MessageSource = 'composer' | 'suggestion' | 'human' | 'pending' | 'voice';
type Decision = 'confirm' | 'cancel';
type IntroStatus = 'pending' | 'playing' | 'blocked' | 'done';

/** Silence before the transcript moves to review, and the auto-send delay after that. */
const SILENCE_MS = 1_500;
const AUTO_SEND_MS = 3_000;
const AUTO_SEND_TICK_MS = 150;
/** Small delay so StrictMode's first cleanup can cancel the timer before the intro starts. */
const INTRO_DELAY_MS = 80;

let turnSequence = 0;
function nextTurnId(): string {
  turnSequence += 1;
  return `turn-${turnSequence}`;
}

/** Formats seconds as m:ss. */
function formatCountdown(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) ? Math.max(0, Math.ceil(totalSeconds)) : 0;
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

function recognitionErrorKey(error: RecognitionErrorType | null): string {
  switch (error) {
    case 'permission-denied':
      return 'talk.voice.errors.permissionDenied';
    case 'no-speech':
      return 'talk.voice.errors.noSpeech';
    case 'network':
      return 'talk.voice.errors.network';
    case 'audio-capture':
      return 'talk.voice.errors.audioCapture';
    case 'unsupported':
      return 'talk.voice.errors.unsupported';
    case 'aborted':
      return 'talk.voice.errors.aborted';
    default:
      return 'talk.voice.errors.unknown';
  }
}

function decisionErrorFor(error: unknown, decision: Decision): TalkError {
  if (error instanceof ApiError) {
    if (error.status === 429) return { key: 'talk.errors.decisionRateLimited' };
    if (
      error.status === null ||
      error.status >= 500 ||
      error.code === 'NETWORK' ||
      error.code === 'TIMEOUT' ||
      error.code === 'UPSTREAM_UNAVAILABLE' ||
      error.code === 'CIRCUIT_OPEN' ||
      error.code === 'INTERNAL'
    ) {
      return {
        key:
          decision === 'confirm'
            ? 'talk.errors.confirmUnavailable'
            : 'talk.errors.cancelUnavailable',
      };
    }
  }
  return { key: decision === 'confirm' ? 'talk.errors.confirmFailed' : 'talk.errors.cancelFailed' };
}

export function TalkPage() {
  const { t, i18n } = useTranslation();
  const { status: authStatus, requireAuth, withAuthRetry } = useAuth();
  const online = useOnlineStatus();
  const prefersReducedMotion = useReducedMotion() ?? false;
  const reduceEffectsSetting = useAccessibility((state) => state.reduceEffects);
  const reduceEffects = useReduceEffects();
  const sphereQuality = useSphereQuality({
    prefersReducedMotion,
    reduceEffects: reduceEffectsSetting,
  });
  const queryClient = useQueryClient();
  const language: Language = isLanguage(i18n.language) ? i18n.language : 'en';

  const largerText = useAccessibility((state) => state.largerText);
  const switchScanning = useAccessibility((state) => state.switchScanning);
  const spokenReplies = useAccessibility((state) => state.spokenReplies);
  // The navbar owns the Spoken replies toggle and the Talk to a person button. This screen
  // reacts to them so the controls work from any page.
  const pendingHuman = useTalkQuickActions((state) => state.pendingHuman);
  const consumeHuman = useTalkQuickActions((state) => state.consumeHuman);
  const setHumanDisabled = useTalkQuickActions((state) => state.setHumanDisabled);
  const handledHumanRef = useRef(false);
  const sendQuickRef = useRef<((text: string, source: 'suggestion' | 'human') => void) | null>(
    null,
  );
  const firstUseHeadingId = useId();

  const [turns, setTurns] = useState<Turn[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [assistantState, setAssistantState] = useState<AssistantState | null>(null);
  const [draft, setDraft] = useState<AssistantDraft | null>(null);
  const [confirmation, setConfirmation] = useState<ConfirmationState | null>(null);
  const [deciding, setDeciding] = useState<Decision | null>(null);
  const [receiptId, setReceiptId] = useState<string | null>(null);

  const [composer, setComposer] = useState('');
  const [sending, setSending] = useState(false);
  const [inFlightUser, setInFlightUser] = useState<string | null>(null);
  const [sendError, setSendError] = useState<TalkError | null>(null);
  const [rateLimitUntil, setRateLimitUntil] = useState(0);

  const [pendingFirst, setPendingFirst] = useState<string | null>(() => readPendingMessage());
  const [now, setNow] = useState(() => Date.now());

  // Voice conversation loop and composer focus (the keyboard opening shrinks the sphere).
  const [composerFocused, setComposerFocused] = useState(false);
  const [introStatus, setIntroStatus] = useState<IntroStatus>('pending');
  const [convState, setConvStateRaw] = useState<ConversationState>('idle');
  const [reviewText, setReviewText] = useState('');
  const [autoSendDeadline, setAutoSendDeadline] = useState<number | null>(null);
  const [autoSendLeft, setAutoSendLeft] = useState(0);
  const [voiceNotice, setVoiceNotice] = useState<{ key: string; tone: 'info' | 'alert' } | null>(
    null,
  );
  const [textOnly, setTextOnly] = useState(false);
  const [firstUseOpen, setFirstUseOpen] = useState(false);
  const [hasUtterance, setHasUtterance] = useState(false);

  const pageRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const receiptTopRef = useRef<HTMLDivElement>(null);
  const sendingRef = useRef(false);
  const decidingRef = useRef(false);
  const promptOpenedRef = useRef(false);
  const pendingSendRef = useRef(false);

  const convStateRef = useRef<ConversationState>('idle');
  const reviewTextRef = useRef('');
  const autoSendDeadlineRef = useRef<number | null>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const silenceStopRef = useRef(false);
  const suppressStopRef = useRef(false);
  const micUsedRef = useRef(false);
  const pendingReopenRef = useRef(false);
  const speechRunRef = useRef(0);
  const lastUtteranceRef = useRef<LastUtterance | null>(null);
  const tRef = useRef(t);
  const introStartedRef = useRef(false);
  const introDoneRef = useRef(false);
  const playIntroRef = useRef<() => void>(() => {});
  const handlePlayIntroRef = useRef<() => void>(() => {});

  const inputRef = composerRef;

  const setConvState = useCallback((next: ConversationState) => {
    convStateRef.current = next;
    setConvStateRaw(next);
  }, []);

  const clearSilenceTimer = useCallback(() => {
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  }, []);

  const disarmAutoSend = useCallback(() => {
    autoSendDeadlineRef.current = null;
    setAutoSendDeadline(null);
    setAutoSendLeft(0);
  }, []);

  const focusComposerSoon = useCallback(() => {
    window.setTimeout(() => composerRef.current?.focus(), 0);
  }, []);

  const expiresAt = confirmation ? Date.parse(confirmation.item.expires_at) : Number.NaN;
  const confirmationExpired = confirmation
    ? confirmation.expired || !Number.isFinite(expiresAt) || now >= expiresAt
    : false;
  const expiresIn = formatCountdown((expiresAt - now) / 1000);

  // Tick only while a confirmation or a rate-limit countdown is live.
  useEffect(() => {
    const confirmationTicking = Boolean(
      confirmation && !confirmation.expired && Number.isFinite(expiresAt) && expiresAt > now,
    );
    const rateTicking = rateLimitUntil > now;
    if (!confirmationTicking && !rateTicking) return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [confirmation, expiresAt, now, rateLimitUntil]);

  const rateLeft = Math.max(0, Math.ceil((rateLimitUntil - now) / 1000));
  const rateLimited = rateLimitUntil > now;

  // Latest values for timers and async callbacks that outlive the render they were made in.
  const liveRef = useRef({
    authStatus,
    online,
    rateLimited,
    switchScanning,
    largerText,
    spokenReplies,
    language,
  });
  useEffect(() => {
    liveRef.current = {
      authStatus,
      online,
      rateLimited,
      switchScanning,
      largerText,
      spokenReplies,
      language,
    };
  });
  useEffect(() => {
    tRef.current = t;
  });

  // ---------------------------------------------------------------- speech to text

  function handleRecognitionUpdate(snapshot: { transcript: string }): void {
    if (convStateRef.current !== 'listening') return;
    if (!snapshot.transcript.trim()) return;
    clearSilenceTimer();
    silenceTimerRef.current = window.setTimeout(() => {
      silenceTimerRef.current = null;
      if (convStateRef.current !== 'listening') return;
      silenceStopRef.current = true;
      stopRecognition();
    }, SILENCE_MS);
  }

  function enterReview(text: string, allowAutoSend: boolean): void {
    clearRecognition();
    reviewTextRef.current = text;
    setReviewText(text);
    setVoiceNotice(null);
    setFirstUseOpen(false);
    setConvState('review');
    const live = liveRef.current;
    disarmAutoSend();
    if (
      allowAutoSend &&
      !live.switchScanning &&
      !live.largerText &&
      live.online &&
      !live.rateLimited
    ) {
      const deadline = Date.now() + AUTO_SEND_MS;
      autoSendDeadlineRef.current = deadline;
      setAutoSendDeadline(deadline);
      setAutoSendLeft(Math.ceil(AUTO_SEND_MS / 1000));
    }
  }

  function handleRecognitionStop(
    reason: RecognitionStopReason,
    text: string,
    error: RecognitionErrorType | null,
  ): void {
    const wasSilence = silenceStopRef.current;
    silenceStopRef.current = false;
    clearSilenceTimer();
    if (suppressStopRef.current) {
      suppressStopRef.current = false;
      return;
    }
    if (convStateRef.current !== 'listening') return;

    const trimmed = text.trim();

    if (reason === 'error') {
      const key = recognitionErrorKey(error);
      if (trimmed) {
        // Keep what was heard; the citizen decides whether to send it.
        enterReview(trimmed, false);
        setVoiceNotice({ key, tone: 'alert' });
        return;
      }
      if (error === 'no-speech') {
        setVoiceNotice({ key: 'talk.voice.errors.noSpeech', tone: 'info' });
      } else {
        setVoiceNotice({ key, tone: 'alert' });
      }
      setConvState('error');
      return;
    }

    if (!trimmed) {
      if (reason === 'limit') {
        setVoiceNotice({ key: 'talk.voice.errors.nothingHeard', tone: 'info' });
      }
      setConvState('idle');
      return;
    }

    enterReview(trimmed, wasSilence || reason === 'limit');
  }

  const recognition = useSpeechRecognition({
    lang: speechLocale(language),
    onStop: (reason, text, error) => handleRecognitionStop(reason, text, error),
    onUpdate: (snapshot) => handleRecognitionUpdate(snapshot),
    // Listening level: each recognition result nudges the sphere. No extra microphone stream.
    onResult: () => voiceLevel.pulse(0.82),
  });
  const {
    supported: micSupported,
    transcript: liveTranscript,
    start: startRecognition,
    stop: stopRecognition,
    abort: abortRecognition,
    clear: clearRecognition,
  } = recognition;

  const micSupportedRef = useRef(micSupported);
  useEffect(() => {
    micSupportedRef.current = micSupported;
  }, [micSupported]);

  // ---------------------------------------------------------------- text to speech

  function maybeReopenMic(): void {
    const reopen = pendingReopenRef.current;
    pendingReopenRef.current = false;
    if (!reopen) return;
    if (convStateRef.current !== 'idle') return;
    if (!micSupportedRef.current || !micUsedRef.current) return;
    if (sendingRef.current || decidingRef.current) return;
    beginListeningNow();
  }

  /**
   * Speaks text. Sensitive text (confirmation summaries, sealed complaints) always uses the
   * browser voice. Any recognition in progress is stopped before audio starts.
   */
  function speakText(
    text: string,
    options: {
      language?: Language;
      sensitive?: boolean;
      afterEnd?: () => void;
      onOutcome?: (outcome: SpeechOutcome) => void;
      /** False for the intro, which should not trigger the global "text only" notice. */
      reportUnavailable?: boolean;
      /** False for the intro, which is not a reply the Repeat button should replay. */
      remember?: boolean;
    } = {},
  ): void {
    const clean = text.trim();
    if (!clean) {
      options.afterEnd?.();
      return;
    }
    const targetLanguage = options.language ?? language;
    clearSilenceTimer();
    disarmAutoSend();
    if (convStateRef.current === 'listening') {
      suppressStopRef.current = true;
      abortRecognition();
    }
    if (options.remember !== false) {
      lastUtteranceRef.current = {
        text: clean,
        language: targetLanguage,
        sensitive: options.sensitive === true,
      };
      setHasUtterance(true);
    }
    setTextOnly(false);
    setVoiceNotice(null);
    setFirstUseOpen(false);
    const token = speechRunRef.current + 1;
    speechRunRef.current = token;
    setConvState('speaking');
    const afterEnd = options.afterEnd;
    const onOutcome = options.onOutcome;
    void speech
      .speak(clean, targetLanguage, { sensitive: options.sensitive === true })
      .then((outcome) => {
        if (speechRunRef.current !== token) return;
        speechRunRef.current = token + 1;
        if (outcome === 'stopped') {
          setConvState('paused');
          onOutcome?.('stopped');
          return;
        }
        if (outcome === 'unavailable' && options.reportUnavailable !== false) setTextOnly(true);
        setConvState('idle');
        onOutcome?.(outcome);
        afterEnd?.();
      });
  }

  /** Marks the intro as finished so it never returns after a later view change. */
  const finishIntro = useCallback(() => {
    if (introDoneRef.current) return;
    introDoneRef.current = true;
    introStartedRef.current = true;
    setIntroStatus('done');
  }, []);

  function speakIntro(): void {
    setIntroStatus('playing');
    speakText(tRef.current('talk.voice.intro'), {
      remember: false,
      reportUnavailable: false,
      onOutcome: (outcome) => {
        if (outcome === 'unavailable') {
          // Most often the browser blocked autoplay; keep the text and offer a button.
          introStartedRef.current = false;
          setIntroStatus('blocked');
          return;
        }
        introDoneRef.current = true;
        setIntroStatus('done');
      },
    });
  }

  /** Automatic intro once on page load, only while the citizen has not started anything. */
  function playIntro(): void {
    if (introStartedRef.current || introDoneRef.current) return;
    if (convStateRef.current !== 'idle' || sendingRef.current) return;
    introStartedRef.current = true;
    speakIntro();
  }

  function handlePlayIntro(): void {
    if (introStartedRef.current || introDoneRef.current) return;
    if (convStateRef.current !== 'idle' || sendingRef.current) return;
    introStartedRef.current = true;
    speakIntro();
  }

  const presentReplyRef = useRef<
    (spokenText: string, shouldReopen: boolean, replyLanguage: Language) => void
  >(() => {});
  useEffect(() => {
    presentReplyRef.current = (spokenText, shouldReopen, replyLanguage) => {
      pendingReopenRef.current = shouldReopen;
      const live = liveRef.current;
      if (!live.spokenReplies || !spokenText) {
        setConvState('idle');
        maybeReopenMic();
        return;
      }
      speakText(spokenText, {
        language: replyLanguage,
        sensitive: false,
        afterEnd: maybeReopenMic,
      });
    };
  });

  const haltVoiceForSend = useCallback(() => {
    clearSilenceTimer();
    disarmAutoSend();
    if (convStateRef.current === 'listening') {
      suppressStopRef.current = true;
      abortRecognition();
    }
    if (speech.isSpeaking()) {
      speech.stop();
      speechRunRef.current += 1;
    }
  }, [abortRecognition, clearSilenceTimer, disarmAutoSend]);

  // Keep the latest intro starters reachable from the mount-only autoplay timer and the
  // first-gesture retry listener.
  useEffect(() => {
    playIntroRef.current = playIntro;
    handlePlayIntroRef.current = handlePlayIntro;
  });

  // When autoplay was blocked, the first tap or key press elsewhere plays the intro once.
  // Speaking controls and the composer are excluded so tapping the mic never replays it.
  useEffect(() => {
    if (introStatus !== 'blocked') return;
    const onFirstGesture = (event: Event) => {
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest(
          '[data-slot="sphere"], [data-slot="mic-button"], [data-slot="voice-intro-play"], textarea, input',
        )
      ) {
        return;
      }
      handlePlayIntroRef.current();
    };
    window.addEventListener('pointerdown', onFirstGesture);
    window.addEventListener('keydown', onFirstGesture);
    return () => {
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
    };
  }, [introStatus]);

  // Try the intro once per page load. The short delay lets StrictMode's first cleanup cancel
  // the first timer before any audio starts, so it never plays twice in development.
  useEffect(() => {
    if (introDoneRef.current || introStartedRef.current) return;
    const id = window.setTimeout(() => playIntroRef.current(), INTRO_DELAY_MS);
    return () => window.clearTimeout(id);
  }, []);

  // ---------------------------------------------------------------- sending

  const dispatchMessage = useCallback(
    async (text: string, source: MessageSource) => {
      if (sendingRef.current) return;
      finishIntro();
      haltVoiceForSend();
      reviewTextRef.current = '';
      setReviewText('');
      sendingRef.current = true;
      setSending(true);
      setInFlightUser(text);
      setSendError(null);
      setVoiceNotice(null);
      setTextOnly(false);
      setConvState('sending');

      try {
        const request = withAuthRetry(() =>
          sendAssistantMessage({ conversation_id: conversationId ?? undefined, message: text }),
        );
        setConvState('thinking');
        const response = await request;
        setTurns((current) => [
          ...current,
          {
            id: nextTurnId(),
            user: text,
            reply: response.reply,
            suggestions: response.suggested_replies,
          },
        ]);
        // The text is now in the thread, so the composer can be emptied.
        if (source === 'composer' || source === 'pending' || source === 'voice') {
          setComposer((current) => (current.trim() === text ? '' : current));
        }
        setConversationId(response.conversation_id);
        setAssistantState(response.state);
        setDraft(response.draft);
        setReceiptId(null);
        setConfirmation(
          response.pending_confirmation
            ? { item: response.pending_confirmation, expired: false, error: null }
            : null,
        );
        setRateLimitUntil(0);
        setNow(Date.now());

        // Never read a GRV reference aloud.
        const replyLanguage = isLanguage(response.language)
          ? response.language
          : liveRef.current.language;
        const spokenText = response.reply
          .replace(/GRV-[A-Za-z0-9-]+/gi, tRef.current('talk.yourComplaint'))
          .trim();
        // The request is finished: clear the in-flight flag before the reply is spoken or
        // the mic may reopen, so the post-reply voice flow is not mistaken for "still sending".
        sendingRef.current = false;
        setSending(false);
        setInFlightUser(null);
        presentReplyRef.current(
          spokenText,
          response.state === 'awaiting_clarification',
          replyLanguage,
        );
      } catch (caught) {
        const mapped = sendErrorFor(caught);
        if (isRateLimitError(caught) && caught.retryAfterMs) {
          setRateLimitUntil(Date.now() + caught.retryAfterMs);
          setSendError(mapped);
        } else if (isRateLimitError(caught)) {
          setSendError({ key: 'talk.errors.rateLimitedNoTime' });
        } else {
          setSendError(mapped);
        }
        setNow(Date.now());

        // Never lose the citizen's text: put it back where they can send it again.
        setComposer((current) => {
          if (
            source === 'composer' ||
            source === 'pending' ||
            source === 'voice' ||
            current.trim().length === 0
          ) {
            return text;
          }
          return current;
        });
        setConvState('error');
        focusComposerSoon();
      } finally {
        sendingRef.current = false;
        setSending(false);
        setInFlightUser(null);
      }
    },
    [conversationId, finishIntro, focusComposerSoon, haltVoiceForSend, setConvState, withAuthRetry],
  );

  const sendVoiceText = useCallback(
    (raw: string) => {
      const text = raw.trim();
      if (!text) return;
      reviewTextRef.current = '';
      setReviewText('');
      setConvState('idle');
      if (text.length > MAX_MESSAGE_LENGTH) {
        setSendError({ key: 'talk.errors.tooLong' });
        return;
      }
      const live = liveRef.current;
      if (live.authStatus !== 'authenticated') {
        // Same as a typed first message: wait in sessionStorage, then sign in and send.
        writePendingMessage(text);
        setPendingFirst(text);
        setSendError(null);
        return;
      }
      if (sendingRef.current || !live.online || live.rateLimited) {
        setComposer((current) => (current.trim().length === 0 ? text : current));
        if (!live.online) setSendError({ key: 'talk.errors.offline' });
        else if (live.rateLimited) setSendError({ key: 'talk.errors.rateLimitedNoTime' });
        return;
      }
      void dispatchMessage(text, 'voice');
    },
    [dispatchMessage, setConvState],
  );

  // Auto-send after the review step. Any touch or key cancels it.
  useEffect(() => {
    if (convState !== 'review' || autoSendDeadline === null) return;
    const cancel = () => {
      disarmAutoSend();
    };
    const cancelEvents = ['pointerdown', 'keydown', 'touchstart'] as const;
    for (const name of cancelEvents) window.addEventListener(name, cancel, true);

    const interval = window.setInterval(() => {
      const deadline = autoSendDeadlineRef.current;
      if (deadline === null) {
        window.clearInterval(interval);
        return;
      }
      const remaining = deadline - Date.now();
      if (remaining > 0) {
        setAutoSendLeft(Math.max(1, Math.ceil(remaining / 1000)));
        return;
      }
      window.clearInterval(interval);
      const text = reviewTextRef.current.trim();
      disarmAutoSend();
      const live = liveRef.current;
      // Re-check the accessibility switches: never auto-send with them on.
      if (convStateRef.current !== 'review' || !text) return;
      if (live.switchScanning || live.largerText) return;
      sendVoiceText(text);
    }, AUTO_SEND_TICK_MS);

    return () => {
      for (const name of cancelEvents) window.removeEventListener(name, cancel, true);
      window.clearInterval(interval);
    };
  }, [autoSendDeadline, convState, disarmAutoSend, sendVoiceText]);

  // ---------------------------------------------------------------- mic controls

  function beginListeningNow(): void {
    if (!micSupportedRef.current) return;
    finishIntro();
    pendingReopenRef.current = false;
    speech.stop();
    speechRunRef.current += 1;
    clearSilenceTimer();
    disarmAutoSend();
    clearRecognition();
    reviewTextRef.current = '';
    setReviewText('');
    setVoiceNotice(null);
    setFirstUseOpen(false);
    setTextOnly(false);
    setSendError((current) => (current && !current.countdown ? null : current));
    composerRef.current?.blur();
    micUsedRef.current = true;
    setConvState('listening');
    startRecognition();
  }

  function beginListening(): void {
    if (!micSupportedRef.current) return;
    if (!hasSeenVoiceNotice()) {
      // The citizen is about to speak; the intro or reply must not play behind the notice.
      finishIntro();
      pendingReopenRef.current = false;
      disarmAutoSend();
      if (speech.isSpeaking()) {
        speechRunRef.current += 1;
        speech.stop();
      }
      setConvState('idle');
      setFirstUseOpen(true);
      return;
    }
    beginListeningNow();
  }

  function handleMicPress(): void {
    if (!micSupportedRef.current) return;
    const state = convStateRef.current;
    if (state === 'speaking') {
      // Tapping while speaking stops the audio and starts listening (after the notice,
      // the first time).
      beginListening();
      return;
    }
    if (state === 'listening') {
      clearSilenceTimer();
      silenceStopRef.current = false;
      stopRecognition();
      return;
    }
    if (state === 'review' || state === 'sending' || state === 'thinking') return;
    beginListening();
  }

  function handleFirstUseContinue(): void {
    markVoiceNoticeSeen();
    setFirstUseOpen(false);
    beginListeningNow();
  }

  function handleReviewSend(): void {
    disarmAutoSend();
    sendVoiceText(reviewTextRef.current);
  }

  function handleReviewEdit(): void {
    disarmAutoSend();
    const text = reviewTextRef.current;
    reviewTextRef.current = '';
    setReviewText('');
    setConvState('idle');
    setVoiceNotice(null);
    setComposer((current) => (current.trim().length === 0 ? text : current));
    focusComposerSoon();
  }

  function handleRepeat(): void {
    const last = lastUtteranceRef.current;
    if (!last) return;
    pendingReopenRef.current = false;
    speakText(last.text, { language: last.language, sensitive: last.sensitive });
  }

  function handleStopSpeaking(): void {
    speech.stop();
  }

  function handleReadConfirmation(): void {
    if (!confirmation) return;
    pendingReopenRef.current = false;
    // Confirmation summaries are sensitive: browser voice only.
    speakText(confirmation.item.summary, { sensitive: true });
  }

  // The navbar speaker toggle can turn spoken replies off from anywhere; stop current speech.
  useEffect(() => {
    if (!spokenReplies && convStateRef.current === 'speaking') {
      speech.stop();
    }
  }, [spokenReplies]);

  // Stop audio and timers when leaving the page.
  useEffect(() => {
    return () => {
      if (silenceTimerRef.current !== null) window.clearTimeout(silenceTimerRef.current);
      speech.stop();
    };
  }, []);

  // ---------------------------------------------------------------- typed flow (Phase 3)

  // A message typed before sign-in is sent as soon as the citizen is authenticated.
  useEffect(() => {
    if (!pendingFirst) {
      promptOpenedRef.current = false;
      pendingSendRef.current = false;
      return;
    }

    if (authStatus === 'authenticated') {
      if (pendingSendRef.current) return;
      pendingSendRef.current = true;
      clearPendingMessage();
      setPendingFirst(null);
      void dispatchMessage(pendingFirst, 'pending');
      return;
    }

    if (authStatus === 'anonymous' && !promptOpenedRef.current) {
      promptOpenedRef.current = true;
      const unsent = pendingFirst;
      void requireAuth().then((signedIn) => {
        promptOpenedRef.current = false;
        if (signedIn) return;
        clearPendingMessage();
        setPendingFirst(null);
        setComposer((current) => (current.trim().length === 0 ? unsent : current));
        focusComposerSoon();
      });
    }
  }, [authStatus, dispatchMessage, focusComposerSoon, pendingFirst, requireAuth]);

  const receiptQuery = useQuery({
    queryKey: complaintQueryKey(receiptId),
    queryFn: () => withAuthRetry(() => getComplaintDetail(receiptId as string)),
    enabled: receiptId !== null && authStatus === 'authenticated',
    staleTime: 0,
    retry: false,
  });

  const shownSendError = sendError?.countdown && !rateLimited ? null : sendError;

  let sendErrorText = '';
  let sendErrorIsCountdown = false;
  if (!online) {
    sendErrorText = t('talk.errors.offline');
  } else if (shownSendError) {
    sendErrorIsCountdown = Boolean(shownSendError.countdown);
    sendErrorText = shownSendError.countdown
      ? t('talk.errors.rateLimited', { time: formatCountdown(rateLeft) })
      : t(shownSendError.key);
  }

  const isBusy = sending || deciding !== null;
  const quickDisabled = isBusy || !online || rateLimited;

  function queueForSignIn(text: string, source: MessageSource) {
    writePendingMessage(text);
    setPendingFirst(text);
    setSendError(null);
    if (source === 'composer') setComposer('');
  }

  function handleComposerSend() {
    const raw = composer;
    const text = raw.trim();
    if (!text || isBusy || !online || rateLimited) return;
    if (raw.length > MAX_MESSAGE_LENGTH) {
      setSendError({ key: 'talk.errors.tooLong' });
      focusComposerSoon();
      return;
    }
    // Sending text turns the home into the conversation; the compact sphere stays.
    finishIntro();
    if (authStatus !== 'authenticated') {
      haltVoiceForSend();
      queueForSignIn(text, 'composer');
      return;
    }
    void dispatchMessage(text, 'composer');
  }

  function sendQuick(text: string, source: 'suggestion' | 'human') {
    const trimmed = text.trim();
    if (!trimmed || isBusy || !online || rateLimited) return;
    finishIntro();
    if (authStatus !== 'authenticated') {
      haltVoiceForSend();
      queueForSignIn(trimmed, source);
      return;
    }
    void dispatchMessage(trimmed, source);
  }
  sendQuickRef.current = sendQuick;

  // Disable the navbar call button while this screen cannot send, and re-enable it on leaving.
  useEffect(() => {
    setHumanDisabled(quickDisabled);
  }, [quickDisabled, setHumanDisabled]);
  useEffect(() => () => setHumanDisabled(false), [setHumanDisabled]);

  // The navbar call button sets pendingHuman (and navigates here if pressed on another page).
  useEffect(() => {
    if (!pendingHuman) {
      handledHumanRef.current = false;
      return;
    }
    if (handledHumanRef.current) return;
    handledHumanRef.current = true;
    consumeHuman();
    sendQuickRef.current?.(tRef.current('talk.talkToPersonMessage'), 'human');
  }, [consumeHuman, pendingHuman]);

  function expireConfirmation() {
    setConfirmation((current) => (current ? { ...current, expired: true, error: null } : current));
    focusComposerSoon();
  }

  function silenceSpeechForDecision() {
    pendingReopenRef.current = false;
    if (speech.isSpeaking()) {
      speech.stop();
      speechRunRef.current += 1;
    }
    if (convStateRef.current === 'speaking' || convStateRef.current === 'paused') {
      setConvState('idle');
    }
  }

  async function handleConfirm() {
    if (!confirmation || confirmationExpired || decidingRef.current) return;
    decidingRef.current = true;
    setDeciding('confirm');
    silenceSpeechForDecision();
    setConfirmation((current) => (current ? { ...current, error: null } : current));

    try {
      const response = await withAuthRetry(() =>
        decideConfirmation(confirmation.item.id, 'confirm'),
      );
      if (response.status === 'confirmed') {
        const publicId = response.result?.public_id;
        if (!publicId) {
          setConfirmation((current) =>
            current ? { ...current, error: { key: 'talk.errors.confirmFailed' } } : current,
          );
          return;
        }
        setConfirmation(null);
        setDraft(null);
        setReceiptId(publicId);
      } else if (response.status === 'expired') {
        expireConfirmation();
      } else {
        setConfirmation((current) =>
          current ? { ...current, error: { key: 'talk.errors.confirmFailed' } } : current,
        );
      }
    } catch (caught) {
      if (isExpiredConfirmationError(caught)) {
        expireConfirmation();
      } else {
        setConfirmation((current) =>
          current ? { ...current, error: decisionErrorFor(caught, 'confirm') } : current,
        );
      }
    } finally {
      decidingRef.current = false;
      setDeciding(null);
    }
  }

  async function handleCancel() {
    if (!confirmation || confirmationExpired || decidingRef.current) return;
    decidingRef.current = true;
    setDeciding('cancel');
    silenceSpeechForDecision();
    setConfirmation((current) => (current ? { ...current, error: null } : current));

    try {
      const response = await withAuthRetry(() =>
        decideConfirmation(confirmation.item.id, 'cancel'),
      );
      if (response.status === 'cancelled') {
        setConfirmation(null);
        focusComposerSoon();
      } else if (response.status === 'expired') {
        expireConfirmation();
      } else {
        setConfirmation((current) =>
          current ? { ...current, error: { key: 'talk.errors.cancelFailed' } } : current,
        );
      }
    } catch (caught) {
      if (isExpiredConfirmationError(caught)) {
        expireConfirmation();
      } else {
        setConfirmation((current) =>
          current ? { ...current, error: decisionErrorFor(caught, 'cancel') } : current,
        );
      }
    } finally {
      decidingRef.current = false;
      setDeciding(null);
    }
  }

  function lookupComplaint(publicId: string): ComplaintDetail | null {
    if (receiptQuery.data && receiptQuery.data.public_id === publicId) return receiptQuery.data;
    return queryClient.getQueryData<ComplaintDetail>(complaintQueryKey(publicId)) ?? null;
  }

  // Bring the newest turn or confirmation card above the pinned composer.
  useEffect(() => {
    if (receiptId || (turns.length === 0 && !sending)) return;
    endRef.current?.scrollIntoView({
      behavior: reduceEffects ? 'auto' : 'smooth',
      block: 'end',
    });
  }, [receiptId, reduceEffects, sending, turns.length]);

  // The receipt opens at its heading. Re-align once the promises load, because the card
  // grows and the browser's scroll anchoring can otherwise leave the heading under the header.
  useEffect(() => {
    if (!receiptId) return;
    receiptTopRef.current?.scrollIntoView({
      behavior: reduceEffects ? 'auto' : 'smooth',
      block: 'start',
    });
  }, [receiptId, reduceEffects, receiptQuery.isError, receiptQuery.isPending]);

  const latestIndex = turns.length - 1;
  const receiptLoading =
    receiptQuery.isPending || (receiptQuery.isError && receiptQuery.isFetching);

  const listening = convState === 'listening';
  const shownNotice =
    voiceNotice ??
    (!micSupported ? { key: 'talk.voice.unsupported', tone: 'info' as const } : null);

  const sphereState = sphereStateFor(convState);
  const sphereErrorLabel = shownNotice ? t(shownNotice.key) : t('talk.voice.sphereState.error');
  const sphereLabel =
    sphereState === 'error' ? sphereErrorLabel : t(`talk.voice.sphereState.${sphereState}`);
  const sphereButtonLabel =
    sphereState === 'listening'
      ? t('talk.voice.micStopLabel')
      : sphereState === 'error'
        ? sphereErrorLabel
        : sphereLabel;

  // One muted line under the sphere: the intro while it is playing or waiting for a tap,
  // the short help line otherwise.
  const introVisible =
    (introStatus === 'playing' || introStatus === 'blocked') &&
    turns.length === 0 &&
    !sending &&
    convState !== 'listening' &&
    convState !== 'review';
  const liveVoiceTranscript = listening && liveTranscript.trim().length > 0 ? liveTranscript : '';
  const hasThread = turns.length > 0 || sending || inFlightUser !== null || receiptId !== null;
  // Once there are messages, or the keyboard is open (the field has focus), the sphere
  // shrinks to 96 px and the conversation takes the screen.
  const conversationMode = hasThread || composerFocused;
  const showInitialHeading = !conversationMode && turns.length === 0 && !sending && !receiptId;

  // Measure the floating composer dock and the section's offset so the home sphere is centered
  // in the space that is actually free, and the conversation end spacer clears the dock.
  useEffect(() => {
    const root = pageRef.current;
    if (!root) return;
    // Only write when a value actually changed, so the section resizing from our own CSS
    // variable never bounces back into the observer.
    const write = (name: string, value: string) => {
      if (root.style.getPropertyValue(name) !== value) root.style.setProperty(name, value);
    };
    const update = () => {
      const dock = root.querySelector<HTMLElement>('[data-slot="composer-dock"]');
      const section = root.querySelector<HTMLElement>('[data-slot="talk-home"]');
      if (dock) write('--talk-dock', `${Math.ceil(dock.getBoundingClientRect().height)}px`);
      if (section) {
        write('--talk-top', `${Math.ceil(section.getBoundingClientRect().top + window.scrollY)}px`);
      }
    };
    update();
    const dock = root.querySelector<HTMLElement>('[data-slot="composer-dock"]');
    const section = root.querySelector<HTMLElement>('[data-slot="talk-home"]');
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    if (dock) observer?.observe(dock);
    if (section) observer?.observe(section);
    window.addEventListener('resize', update);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [conversationMode, language]);

  return (
    <div
      ref={pageRef}
      data-slot="talk-page"
      data-view={conversationMode ? 'conversation' : 'voice'}
      data-conversation-state={assistantState ?? 'none'}
      data-voice-state={convState}
      className="talk-page"
    >
      <div className="mx-auto w-full max-w-[640px] px-4 sm:px-6">
        <section
          data-slot="talk-home"
          data-view={conversationMode ? 'conversation' : 'voice'}
          className={
            conversationMode
              ? 'flex flex-col items-center pt-1'
              : 'talk-home flex flex-col items-center justify-center pt-2 text-center'
          }
        >
          {showInitialHeading ? (
            <h1 className="text-pretty-wrap mb-0.5 max-w-[15ch] text-h1 text-ink">
              <WordRise key={language} text={t('talk.homeHeading')} />
            </h1>
          ) : null}

          <VoiceSphere
            state={sphereState}
            quality={sphereQuality}
            label={sphereLabel}
            buttonLabel={sphereButtonLabel}
            onPress={handleMicPress}
            disabled={isBusy}
            compact={conversationMode}
            interactive={micSupported}
          />

          {!conversationMode ? (
            <div
              data-slot="voice-subtitles"
              aria-live="polite"
              className="mt-1 flex w-full max-w-[36rem] flex-col items-center gap-2"
            >
              {liveVoiceTranscript ? (
                <p
                  data-slot="voice-transcript"
                  className="transcript-quote text-pretty-wrap max-w-[32ch] text-lead break-words text-ink italic"
                >
                  <TranscriptWords text={liveVoiceTranscript} />
                </p>
              ) : null}

              {introVisible ? (
                <p
                  data-slot="voice-intro"
                  className="text-pretty-wrap max-w-[38ch] text-small break-words text-muted"
                >
                  {t('talk.voice.intro')}
                </p>
              ) : sphereState === 'idle' || sphereState === 'paused' ? (
                <p data-slot="voice-help" className="text-small text-muted">
                  {t('talk.voice.homeIdle')}
                </p>
              ) : null}
            </div>
          ) : liveVoiceTranscript ? (
            <p
              data-slot="voice-transcript"
              className="transcript-quote text-pretty-wrap mt-1 max-w-[32ch] text-center text-lead break-words text-ink italic"
            >
              <TranscriptWords text={liveVoiceTranscript} />
            </p>
          ) : null}

          {hasThread ? (
            <div
              role="log"
              aria-label={t('talk.threadLabel')}
              aria-live="polite"
              aria-busy={sending}
              data-slot="conversation"
              className="w-full pt-5"
            >
              <ol className="flex flex-col gap-8">
                {turns.map((turn, index) => {
                  const isLatest = index === latestIndex;
                  const handedOff = isLatest && assistantState === 'handed_off';
                  return (
                    <li key={turn.id}>
                      <div
                        data-slot="user-message"
                        className="ml-auto w-fit max-w-[88%] rounded-card rounded-br-[6px] bg-lilac/15 px-4 py-3 text-body break-words whitespace-pre-wrap text-ink"
                      >
                        {turn.user}
                      </div>

                      <p
                        data-slot="assistant-message"
                        className="text-pretty-wrap mt-4 text-lead break-words whitespace-pre-wrap text-ink"
                      >
                        <AssistantReply
                          key={`${turn.id}-${language}`}
                          text={turn.reply}
                          lookupComplaint={lookupComplaint}
                          animate={isLatest && !reduceEffects && !prefersReducedMotion}
                        />
                      </p>

                      {handedOff ? (
                        <div
                          role="status"
                          data-slot="handoff-notice"
                          className="mt-4 flex items-start gap-2.5 rounded-card border border-info/20 bg-info-bg px-4 py-3 text-body text-info"
                        >
                          <UserRound
                            aria-hidden="true"
                            className="mt-1 size-5 shrink-0"
                            strokeWidth={1.75}
                          />
                          <p>{t('talk.handedOff')}</p>
                        </div>
                      ) : null}

                      {isLatest && draft ? <DraftPanel draft={draft} /> : null}

                      {isLatest && confirmation ? (
                        <ConfirmationCard
                          confirmation={confirmation.item}
                          expired={confirmationExpired}
                          expiresIn={expiresIn}
                          deciding={deciding}
                          errorText={confirmation.error ? t(confirmation.error.key) : ''}
                          onConfirm={() => void handleConfirm()}
                          onCancel={() => void handleCancel()}
                          onReadAloud={handleReadConfirmation}
                        />
                      ) : null}

                      {isLatest && turn.suggestions.length > 0 && !confirmation && !receiptId ? (
                        <div
                          data-slot="suggested-replies"
                          className="mt-5 flex flex-col items-start gap-2.5 sm:flex-row sm:flex-wrap"
                        >
                          {turn.suggestions.slice(0, 3).map((suggestion, suggestionIndex) => (
                            <button
                              key={`${turn.id}-suggestion-${suggestionIndex}`}
                              type="button"
                              data-slot="suggested-reply"
                              onClick={() => sendQuick(suggestion, 'suggestion')}
                              disabled={quickDisabled}
                              className="min-h-12 max-w-full rounded-chip border border-line bg-surface px-4 py-2 text-left text-body text-ink transition-[background-color,border-color,transform] duration-200 ease-out hover:border-ink/35 hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link active:scale-[0.985] disabled:pointer-events-none disabled:opacity-55 motion-reduce:active:scale-100"
                            >
                              <AssistantText text={suggestion} lookupComplaint={lookupComplaint} />
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </li>
                  );
                })}

                {sending ? (
                  <li data-slot="turn-pending">
                    {inFlightUser ? (
                      <div
                        data-slot="user-message"
                        className="ml-auto w-fit max-w-[88%] rounded-card rounded-br-[6px] bg-lilac/15 px-4 py-3 text-body break-words whitespace-pre-wrap text-ink"
                      >
                        {inFlightUser}
                      </div>
                    ) : null}
                    <div
                      role="status"
                      data-slot="thinking"
                      className="mt-4 flex items-center gap-2.5 text-body text-muted"
                    >
                      <span aria-hidden="true" className="thinking-dots">
                        <span />
                        <span />
                        <span />
                      </span>
                      <span>{t('talk.thinking')}</span>
                    </div>
                  </li>
                ) : null}
              </ol>

              {receiptId ? (
                <div ref={receiptTopRef} aria-hidden="true" className="scroll-mt-24" />
              ) : null}
              {receiptId ? (
                <Receipt
                  publicId={receiptId}
                  detail={receiptQuery.data}
                  loading={receiptLoading}
                  error={receiptQuery.isError ? receiptQuery.error : null}
                  retrying={receiptQuery.isFetching && receiptQuery.isError}
                  onRetry={() => void receiptQuery.refetch()}
                />
              ) : null}

              {/* Sized from the measured composer dock so the newest turn clears it. */}
              <div ref={endRef} aria-hidden="true" className="talk-end-spacer" />
            </div>
          ) : null}
        </section>
      </div>

      <Composer
        value={composer}
        onChange={(value) => {
          setComposer(value);
          if (sendError && !sendError.countdown) setSendError(null);
          if (value.length > 0 && convStateRef.current === 'review') {
            disarmAutoSend();
            reviewTextRef.current = '';
            setReviewText('');
            setVoiceNotice(null);
            setConvState('idle');
          }
        }}
        onSend={handleComposerSend}
        onFocus={() => setComposerFocused(true)}
        onBlur={() => setComposerFocused(false)}
        inputRef={inputRef}
        busy={isBusy}
        offline={!online}
        blocked={rateLimited}
        errorText={sendErrorText}
        errorIsCountdown={sendErrorIsCountdown}
        mic={
          micSupported
            ? {
                label: listening ? t('talk.voice.micStopLabel') : t('talk.voice.micLabel'),
                listening,
                disabled: isBusy,
                onPress: handleMicPress,
              }
            : null
        }
        voiceSlot={
          <VoicePanel
            state={convState}
            reviewText={reviewText}
            autoSendIn={autoSendDeadline !== null ? autoSendLeft : null}
            notice={shownNotice}
            textOnly={textOnly}
            noticeOpen={firstUseOpen}
            showStateLabel={false}
            canRepeat={hasUtterance}
            introPlayable={introVisible && introStatus === 'blocked'}
            onPlayIntro={handlePlayIntro}
            onReviewSend={handleReviewSend}
            onReviewEdit={handleReviewEdit}
            onRepeat={handleRepeat}
            onStopSpeaking={handleStopSpeaking}
            onNoticeContinue={handleFirstUseContinue}
            onNoticeDismiss={() => setFirstUseOpen(false)}
            noticeHeadingId={firstUseHeadingId}
          />
        }
      />
    </div>
  );
}
