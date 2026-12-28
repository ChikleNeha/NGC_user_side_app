/** States of the voice conversation loop. `thinking` is also shown by the thread's dots. */
export type ConversationState =
  'idle' | 'listening' | 'review' | 'sending' | 'thinking' | 'speaking' | 'paused' | 'error';
