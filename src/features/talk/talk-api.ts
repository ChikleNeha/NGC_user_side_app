import { api, type Language, type PublicId } from '@/lib/api';

/**
 * Assistant conversation contract.
 *
 * Taken from spec §12.2 and Appendix A. No OpenAPI file is available yet, so optional fields
 * are tolerated by the normalizers below. Keep this shape in one place until the generated
 * schema can replace it.
 */

export type AssistantState =
  'open' | 'awaiting_clarification' | 'awaiting_confirmation' | 'handed_off';

export interface AssistantDraft {
  description: string;
  missing_required: string[];
  next_question_key?: string | null;
}

export interface PendingConfirmation {
  id: string;
  summary: string;
  expires_at: string;
}

export interface AssistantMessageRequest {
  conversation_id?: string;
  message: string;
}

export interface AssistantMessageResponse {
  conversation_id: string;
  reply: string;
  language?: Language | string;
  state: AssistantState;
  pending_confirmation: PendingConfirmation | null;
  suggested_replies: string[];
  draft: AssistantDraft | null;
  trace_id?: string;
}

export type ConfirmationDecision = 'confirm' | 'cancel';

export interface ConfirmationResult {
  public_id?: PublicId | string;
  status?: string;
}

export interface ConfirmationResponse {
  status: 'confirmed' | 'cancelled' | 'expired' | string;
  result?: ConfirmationResult | null;
  trace_id?: string;
}

interface JsonRecord {
  [key: string]: unknown;
}

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function stringValue(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function normalizeDraft(value: unknown): AssistantDraft | null {
  if (!isRecord(value) || typeof value.description !== 'string') return null;
  const missing = Array.isArray(value.missing_required)
    ? value.missing_required.filter((item): item is string => typeof item === 'string')
    : [];
  return {
    description: value.description,
    missing_required: missing,
    next_question_key: stringValue(value.next_question_key),
  };
}

function normalizePending(value: unknown): PendingConfirmation | null {
  if (!isRecord(value)) return null;
  const id = stringValue(value.id);
  const summary = stringValue(value.summary);
  const expiresAt = stringValue(value.expires_at);
  if (!id || !summary || !expiresAt) return null;
  return { id, summary, expires_at: expiresAt };
}

const KNOWN_STATES: ReadonlySet<string> = new Set([
  'open',
  'awaiting_clarification',
  'awaiting_confirmation',
  'handed_off',
]);

/** Guards the fields the conversation UI depends on. Unknown/missing extras become neutral values. */
export function normalizeAssistantMessage(raw: unknown): AssistantMessageResponse {
  if (!isRecord(raw)) throw new Error('The assistant response was empty.');
  const conversationId = stringValue(raw.conversation_id);
  if (!conversationId || typeof raw.reply !== 'string') {
    throw new Error('The assistant response did not include a reply.');
  }
  const suggestions = Array.isArray(raw.suggested_replies)
    ? raw.suggested_replies
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .slice(0, 3)
    : [];
  const state = typeof raw.state === 'string' && KNOWN_STATES.has(raw.state) ? raw.state : 'open';
  return {
    conversation_id: conversationId,
    reply: raw.reply,
    language: typeof raw.language === 'string' ? raw.language : undefined,
    state: state as AssistantState,
    pending_confirmation: normalizePending(raw.pending_confirmation),
    suggested_replies: suggestions,
    draft: normalizeDraft(raw.draft),
    trace_id: stringValue(raw.trace_id) ?? undefined,
  };
}

export function normalizeConfirmation(raw: unknown): ConfirmationResponse {
  if (!isRecord(raw) || typeof raw.status !== 'string') {
    throw new Error('The confirmation response was empty.');
  }
  const result = isRecord(raw.result)
    ? {
        public_id: stringValue(raw.result.public_id) ?? undefined,
        status: stringValue(raw.result.status) ?? undefined,
      }
    : null;
  return {
    status: raw.status,
    result,
    trace_id: stringValue(raw.trace_id) ?? undefined,
  };
}

/** Sends one typed message. No automatic retries: a 429 should keep the text with the citizen. */
export async function sendAssistantMessage(
  request: AssistantMessageRequest,
): Promise<AssistantMessageResponse> {
  const body: AssistantMessageRequest = { message: request.message };
  if (request.conversation_id) body.conversation_id = request.conversation_id;
  const raw = await api.post<unknown>('/v1/assistant/messages', body, { maxRetries: 0 });
  return normalizeAssistantMessage(raw);
}

/** Confirms or cancels a server-held confirmation. Only this endpoint executes filing. */
export async function decideConfirmation(
  confirmationId: string,
  decision: ConfirmationDecision,
): Promise<ConfirmationResponse> {
  const raw = await api.post<unknown>(
    `/v1/assistant/confirmations/${encodeURIComponent(confirmationId)}`,
    { decision },
    { maxRetries: 0 },
  );
  return normalizeConfirmation(raw);
}
