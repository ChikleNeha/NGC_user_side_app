/** Pure helpers for the assistant reply reveal (kept apart so component files stay components-only). */

/** Phrases are sentences when short, or word groups, so the reveal stays under 1.2 s. */
export function splitPhrases(text: string): string[] {
  // Short replies fit a phrase already; showing them at once avoids flicker and delays.
  const totalWords = text.trim().split(/\s+/).filter(Boolean).length;
  if (totalWords <= 18) return [text];

  const sentences = text.match(/[^.!?।]+(?:[.!?।]+|$)\s*/g)?.filter((piece) => piece.length > 0);
  if (!sentences || sentences.length === 0) return [text];
  if (sentences.length >= 2) {
    if (sentences.length <= 6) return sentences;
    // Group sentence fragments into at most six pieces.
    const size = Math.ceil(sentences.length / 6);
    const grouped: string[] = [];
    for (let index = 0; index < sentences.length; index += size) {
      grouped.push(sentences.slice(index, index + size).join(''));
    }
    return grouped;
  }
  // One long sentence: split into word groups of roughly equal length.
  const words = sentences[0]!.split(/(\s+)/).filter((part) => part.length > 0);
  const pieces = 5;
  const groupSize = Math.ceil(totalWords / pieces);
  const phrases: string[] = [];
  let current = '';
  let count = 0;
  for (const part of words) {
    const isSpace = /^\s+$/.test(part);
    if (!isSpace && count >= groupSize) {
      phrases.push(current);
      current = '';
      count = 0;
    }
    current += part;
    if (!isSpace) count += 1;
  }
  if (current) phrases.push(current);
  return phrases;
}

const CRISIS_PATTERN =
  /\b(?:crisis|self[\s-]?harm|suicid\w*|helpline|helpline number|tele[\s-]?manas|14416)\b|आत्महत्या|आत्महानी|आत्मघात|हेल्पलाइन|आपातकाल/i;

/** Safety or crisis replies are always shown in full at once, never revealed phrase by phrase. */
export function isCrisisReply(text: string): boolean {
  return CRISIS_PATTERN.test(text);
}
