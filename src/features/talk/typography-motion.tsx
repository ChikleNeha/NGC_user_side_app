import { Fragment, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { AssistantText, type ComplaintLookup } from './assistant-text';
import { isCrisisReply, splitPhrases } from './reply-reveal';

/** CSS custom property for stagger indexes (typed narrowly, never printed). */
function stepStyle(property: string, index: number): CSSProperties {
  return { [property]: index } as CSSProperties;
}

/**
 * Splits text into words for the home heading. Words rise and fade with a 40 ms stagger.
 * Spaces stay as real text nodes so screen readers and Devanagari shaping read normally.
 * Remount with a language key to replay the stagger on a language change.
 */
export function WordRise({ text, className }: { text: string; className?: string }) {
  const parts = useMemo(() => text.split(/(\s+)/).filter((part) => part.length > 0), [text]);
  return (
    <span className={className}>
      {parts.map((part, index) => {
        if (/^\s+$/.test(part)) return <Fragment key={`space-${index}`}>{part}</Fragment>;
        const wordIndex = parts
          .slice(0, index)
          .filter((candidate) => !/^\s+$/.test(candidate)).length;
        return (
          <span
            key={`word-${index}`}
            className="word-rise"
            style={stepStyle('--word-index', wordIndex)}
          >
            {part}
          </span>
        );
      })}
    </span>
  );
}

/**
 * Live transcript words. Words are keyed by position and text, so an unchanged word stays
 * put, a new word fades in, and a corrected word remounts in the same position (no layout
 * jump). Spaces are real text nodes between words.
 */
export function TranscriptWords({ text }: { text: string }) {
  const tokens = useMemo(() => text.trim().split(/\s+/).filter(Boolean), [text]);
  return (
    <>
      {tokens.map((token, index) => (
        <Fragment key={index}>
          {index > 0 ? ' ' : null}
          <span key={`${index}-${token}`} className="transcript-word">
            {token}
          </span>
        </Fragment>
      ))}
    </>
  );
}

export interface AssistantReplyProps {
  text: string;
  lookupComplaint: ComplaintLookup;
  /** False for old turns, reduced motion, or when the whole reply should appear at once. */
  animate?: boolean;
}

/**
 * Assistant reply revealed by phrase. The full text is in the DOM from the first render,
 * so assistive technology gets it once, and a tap or key press shows all phrases at once.
 * Crisis replies and reduced-motion sessions skip the reveal entirely. Remount (by turn
 * id and language) when the reply changes so the reveal starts from the first phrase.
 */
export function AssistantReply({ text, lookupComplaint, animate = false }: AssistantReplyProps) {
  const phrases = useMemo(() => splitPhrases(text), [text]);
  const shouldAnimate = animate && !isCrisisReply(text) && phrases.length > 1;
  const [shown, setShown] = useState(shouldAnimate ? 1 : phrases.length);

  useEffect(() => {
    if (!shouldAnimate || shown >= phrases.length) return;
    // At most ~160 ms per phrase and under 1 s total, so the reveal finishes inside 1.2 s.
    const interval = Math.min(160, Math.floor(900 / Math.max(1, phrases.length - 1)));
    const timer = window.setTimeout(() => {
      setShown((current) => Math.min(current + 1, phrases.length));
    }, interval);
    return () => window.clearTimeout(timer);
  }, [phrases.length, shouldAnimate, shown]);

  // Short, old, crisis and reduced-motion replies render as one plain block: the text stays
  // a direct child of the message paragraph, so assistive tech and copy read it naturally.
  if (!shouldAnimate) {
    return <AssistantText text={text} lookupComplaint={lookupComplaint} />;
  }

  const visible = shown;
  const revealing = visible < phrases.length;
  const showAll = () => {
    if (revealing) setShown(phrases.length);
  };

  return (
    <span
      data-slot="assistant-reply"
      data-revealing={revealing ? 'true' : 'false'}
      role={revealing ? 'button' : undefined}
      tabIndex={revealing ? 0 : undefined}
      onClick={revealing ? showAll : undefined}
      onKeyDown={
        revealing
          ? (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                showAll();
              }
            }
          : undefined
      }
      className={revealing ? 'cursor-pointer' : undefined}
    >
      {phrases.map((phrase, index) => (
        <span key={index} className="phrase" data-shown={index < visible ? 'true' : 'false'}>
          <AssistantText text={phrase} lookupComplaint={lookupComplaint} />
        </span>
      ))}
    </span>
  );
}

/**
 * Confirmation summary rows, staggered by 60 ms. Newlines stay as text nodes so the
 * rendered text is exactly the server summary.
 */
export function ConfirmationSummary({ summary }: { summary: string }) {
  const lines = summary.split('\n');
  return (
    <>
      {lines.map((line, index) => (
        <Fragment key={index}>
          <span
            className="confirmation-row"
            style={stepStyle('--row-index', index)}
            data-slot="confirmation-row"
          >
            {line}
          </span>
          {index < lines.length - 1 ? '\n' : null}
        </Fragment>
      ))}
    </>
  );
}
