import { HttpResponse, http } from 'msw';

/**
 * Development-only assistant mock. It follows the public contract (message -> draft ->
 * server-held confirmation -> complaint) and is intentionally simple. It is never imported
 * by production code; see src/main.tsx and scripts/check-dist.mjs.
 */

type MockLanguage = 'en' | 'mr' | 'hi';

interface MockText {
  askBoth: string;
  askLocality: (taluka: string) => string;
  confirmIntro: string;
  summary: (description: string, taluka: string, locality: string) => string;
  cancelled: string;
  expired: string;
  updated: string;
  useButtons: string;
  alreadyFiled: string;
  handoff: string;
  handoffAck: string;
  category: string;
  department: string;
  statusSubmitted: string;
  promiseAssign: string;
  promiseUpdate: string;
  promiseResolve: string;
  timelineFiled: string;
  suggestions: [string, string, string];
}

const TEXT: Record<MockLanguage, MockText> = {
  en: {
    askBoth: 'Which taluka and locality is this?',
    askLocality: (taluka) => `Which locality or area in ${taluka} is this?`,
    confirmIntro: 'Please check what I have and confirm if it is right.',
    summary: (description, taluka, locality) =>
      `Complaint: ${description}\nTaluka: ${taluka}\nLocality: ${locality}`,
    cancelled: 'Okay, nothing was filed. Tell me what to change.',
    expired:
      'That confirmation has expired and nothing was filed. Tell me what to change, or send the details again.',
    updated: 'I have updated what we have. Please check it again.',
    useButtons: 'Please use “Looks right” or “Change something” on the card to continue.',
    alreadyFiled: 'Your complaint is already filed. You can track it in My complaints.',
    handoff: 'I have asked a person from the team to join. They will reply here.',
    handoffAck: 'Thank you. A person from the team will reply here.',
    category: 'Water supply',
    department: 'Water and Sanitation Department',
    statusSubmitted: 'Submitted',
    promiseAssign: 'Your complaint will be assigned to an officer',
    promiseUpdate: 'You will get a first update',
    promiseResolve: 'The problem will be looked into',
    timelineFiled: 'Complaint received',
    suggestions: ['Haveli, Kondhwa', 'Pune City, Kothrud', 'Mulshi, Paud'],
  },
  mr: {
    askBoth: 'हे कोणत्या तालुक्यातील आणि कोणत्या भागातील आहे?',
    askLocality: (taluka) => `${taluka} तालुक्यातील कोणत्या भागातील आहे?`,
    confirmIntro: 'माझ्याकडे असलेली माहिती तपासा आणि बरोबर असल्यास निश्चित करा.',
    summary: (description, taluka, locality) =>
      `तक्रार: ${description}\nतालुका: ${taluka}\nभाग: ${locality}`,
    cancelled: 'ठीक आहे, काहीही दाखल झाले नाही. काय बदलायचे ते सांगा.',
    expired:
      'ही पुष्टी कालबाह्य झाली आणि काहीही दाखल झाले नाही. काय बदलायचे ते सांगा किंवा माहिती पुन्हा पाठवा.',
    updated: 'मी माहिती बदलली आहे. कृपया ती पुन्हा तपासा.',
    useButtons: 'पुढे जाण्यासाठी कार्डवरील “बरोबर आहे” किंवा “काहीतरी बदला” निवडा.',
    alreadyFiled: 'तुमची तक्रार आधीच दाखल झाली आहे. तुम्ही ती माझ्या तक्रारीमध्ये पाहू शकता.',
    handoff: 'मी संघातील एका व्यक्तीला बोलावले आहे. ती येथे उत्तर देईल.',
    handoffAck: 'धन्यवाद. संघातील एक व्यक्ती येथे उत्तर देईल.',
    category: 'पाणीपुरवठा',
    department: 'पाणी व स्वच्छता विभाग',
    statusSubmitted: 'दाखल',
    promiseAssign: 'तुमची तक्रार अधिकाऱ्याकडे नेमली जाईल',
    promiseUpdate: 'तुम्हाला पहिले अपडेट मिळेल',
    promiseResolve: 'समस्येची तपासणी केली जाईल',
    timelineFiled: 'तक्रार प्राप्त झाली',
    suggestions: ['हवेली, कोंढवा', 'पुणे शहर, कोथरूड', 'मुळशी, पौड'],
  },
  hi: {
    askBoth: 'यह किस तालुके और किस इलाके का है?',
    askLocality: (taluka) => `${taluka} तालुके के किस इलाके या क्षेत्र का है?`,
    confirmIntro: 'मेरे पास जो जानकारी है, उसे देखें और सही हो तो पुष्टि करें।',
    summary: (description, taluka, locality) =>
      `शिकायत: ${description}\nतालुका: ${taluka}\nइलाका: ${locality}`,
    cancelled: 'ठीक है, कुछ दर्ज नहीं हुआ। बताइए क्या बदलना है।',
    expired: 'यह पुष्टि समाप्त हो गई और कुछ दर्ज नहीं हुआ। बताइए क्या बदलना है, या जानकारी फिर से भेजें।',
    updated: 'मैंने जानकारी बदल दी है। कृपया इसे फिर से देखें।',
    useButtons: 'आगे बढ़ने के लिए कार्ड पर “यह सही है” या “कुछ बदलना है” चुनें।',
    alreadyFiled: 'आपकी शिकायत पहले ही दर्ज हो चुकी है। आप इसे मेरी शिकायतों में देख सकते हैं।',
    handoff: 'मैंने टीम के एक व्यक्ति को बुलाया है। वह यहाँ जवाब देगा।',
    handoffAck: 'धन्यवाद। टीम का एक व्यक्ति यहाँ जवाब देगा।',
    category: 'पानी की आपूर्ति',
    department: 'जल और स्वच्छता विभाग',
    statusSubmitted: 'दर्ज',
    promiseAssign: 'आपकी शिकायत किसी अधिकारी को सौंपी जाएगी',
    promiseUpdate: 'आपको पहला अपडेट मिलेगा',
    promiseResolve: 'समस्या की जाँच की जाएगी',
    timelineFiled: 'शिकायत मिली',
    suggestions: ['हवेली, कोंढवा', 'पुणे शहर, कोथरूड', 'मुळशी, पौड'],
  },
};

interface MockPromise {
  kind: string;
  text: string;
  due_at: string;
  status: 'pending' | 'kept' | 'broken';
}

interface MockTimelineItem {
  at: string;
  label: string;
}

interface MockComplaint {
  public_id: string;
  language: MockLanguage;
  filed_at: string;
  status: string;
  category_label: string;
  department_name: string;
  last_update_at: string;
  promises: MockPromise[];
  timeline: MockTimelineItem[];
}

type MockStage = 'start' | 'ask' | 'askLocality' | 'confirm' | 'change' | 'handedOff' | 'filed';

interface MockPending {
  id: string;
  summary: string;
  expiresAt: number;
  status: 'pending' | 'confirmed' | 'cancelled' | 'expired';
}

interface MockConversation {
  id: string;
  language: MockLanguage;
  stage: MockStage;
  description: string | null;
  taluka: string | null;
  locality: string | null;
  pending: MockPending | null;
  complaintId: string | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const CONFIRMATION_TTL_MS = 10 * MINUTE_MS;
const MAX_PER_MINUTE = 20;
const MAX_PER_DAY = 300;
const MAX_MESSAGE_LENGTH = 4000;
const FIRST_PUBLIC_NUMBER = 48213;

let authenticated: () => boolean = () => false;
let sequence = 0;
let publicCounter = FIRST_PUBLIC_NUMBER;
let conversations = new Map<string, MockConversation>();
let complaints = new Map<string, MockComplaint>();
let messageTimes: number[] = [];

/** handlers.ts supplies the session check from its own mock state. */
export function setMockAuthCheck(check: () => boolean): void {
  authenticated = check;
}

export function resetAssistantMock(): void {
  sequence = 0;
  publicCounter = FIRST_PUBLIC_NUMBER;
  conversations = new Map();
  complaints = new Map();
  messageTimes = [];
}

export interface SeedComplaintInput {
  public_id?: string;
  status?: string;
  category_label?: string;
  department_name?: string;
  filed_at?: string;
  last_update_at?: string;
  language?: MockLanguage;
  promises?: MockPromise[];
  timeline?: MockTimelineItem[];
}

/**
 * Test/dev helper: creates a complaint directly in the mock store so tracking states
 * beyond 'submitted' can be exercised without simulating department workflow over time.
 * Never exposed as an HTTP route.
 */
export function seedMockComplaint(input: SeedComplaintInput = {}): MockComplaint {
  const language = input.language ?? 'en';
  const text = TEXT[language];
  const now = Date.now();
  publicCounter += 1;
  const complaint: MockComplaint = {
    public_id: input.public_id ?? `GRV-${publicCounter}`,
    language,
    filed_at: input.filed_at ?? new Date(now).toISOString(),
    status: input.status ?? 'submitted',
    category_label: input.category_label ?? text.category,
    department_name: input.department_name ?? text.department,
    last_update_at: input.last_update_at ?? new Date(now).toISOString(),
    promises:
      input.promises ??
      [
        {
          kind: 'assignment',
          text: text.promiseAssign,
          due_at: addDays(now, 2),
          status: 'pending',
        },
        { kind: 'update', text: text.promiseUpdate, due_at: addDays(now, 5), status: 'pending' },
        {
          kind: 'resolution',
          text: text.promiseResolve,
          due_at: addDays(now, 12),
          status: 'pending',
        },
      ],
    timeline: input.timeline ?? [{ at: new Date(now).toISOString(), label: text.timelineFiled }],
  };
  complaints.set(complaint.public_id, complaint);
  return complaint;
}

function nextTrace(kind: string): string {
  sequence += 1;
  return `mock-trace-assistant-${kind}-${sequence}`;
}

function newId(prefix: string): string {
  sequence += 1;
  return `${prefix}_${sequence}_${Date.now().toString(36)}`;
}

function problem(
  status: number,
  code: string,
  title: string,
  detail: string,
  trace: string,
  retryAfterSeconds?: number,
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/problem+json',
    'X-Trace-Id': trace,
  };
  if (retryAfterSeconds !== undefined) headers['Retry-After'] = String(retryAfterSeconds);
  return HttpResponse.json(
    { type: 'about:blank', title, status, detail, code, trace_id: trace },
    { status, headers },
  );
}

function languageFrom(request: Request): MockLanguage {
  const header = (request.headers.get('Accept-Language') ?? 'en').toLowerCase();
  if (header.startsWith('mr')) return 'mr';
  if (header.startsWith('hi')) return 'hi';
  return 'en';
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();
    return body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function isHumanRequest(message: string): boolean {
  return /person|human|व्यक्ती|माणूस|व्यक्ति|इंसान/i.test(message);
}

function isChangeRequest(message: string): boolean {
  return /change|cancel|बदल|रद्द|badal|badla/i.test(message);
}

function draftOf(conversation: MockConversation) {
  const missing: string[] = [];
  if (!conversation.taluka) missing.push('taluka');
  if (!conversation.locality) missing.push('locality');
  return {
    description: conversation.description ?? '',
    missing_required: missing,
    next_question_key: missing[0] ? `ask_${missing[0]}` : null,
  };
}

function addDays(base: number, days: number): string {
  return new Date(base + days * DAY_MS).toISOString();
}

/** Workflow status keys (schema.sql status_transitions); the mock supplies the words. */
const STATUS_LABELS: Record<string, string> = {
  submitted: 'Submitted',
  triaged: 'Triaged',
  flagged_for_review: 'Flagged for review',
  assigned: 'Assigned',
  in_progress: 'In progress',
  reopened: 'Reopened',
  escalated: 'Escalated',
  awaiting_info: 'Awaiting information',
  resolved_pending_confirmation: 'Resolved, pending confirmation',
  closed: 'Closed',
  rejected: 'Rejected',
  draft: 'Draft',
};

function statusLabelFor(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

function appendTimeline(complaint: MockComplaint, label: string, at: number) {
  complaint.timeline = [{ at: new Date(at).toISOString(), label }, ...complaint.timeline];
  complaint.last_update_at = new Date(at).toISOString();
}

function buildComplaint(conversation: MockConversation, now: number): MockComplaint {
  const text = TEXT[conversation.language];
  publicCounter += 1;
  const complaint: MockComplaint = {
    public_id: `GRV-${publicCounter}`,
    language: conversation.language,
    filed_at: new Date(now).toISOString(),
    status: 'submitted',
    category_label: text.category,
    department_name: text.department,
    last_update_at: new Date(now).toISOString(),
    promises: [
      {
        kind: 'assignment',
        text: text.promiseAssign,
        due_at: addDays(now, 2),
        status: 'pending',
      },
      {
        kind: 'update',
        text: text.promiseUpdate,
        due_at: addDays(now, 5),
        status: 'pending',
      },
      {
        kind: 'resolution',
        text: text.promiseResolve,
        due_at: addDays(now, 12),
        status: 'pending',
      },
    ],
    timeline: [{ at: new Date(now).toISOString(), label: text.timelineFiled }],
  };
  complaints.set(complaint.public_id, complaint);
  return complaint;
}

function responseFor(
  conversation: MockConversation,
  reply: string,
  overrides: {
    suggestions?: string[];
    state?: string;
    pending?: MockPending | null;
    draft?: ReturnType<typeof draftOf> | null;
  } = {},
) {
  return HttpResponse.json({
    conversation_id: conversation.id,
    reply,
    language: conversation.language,
    state:
      overrides.state ??
      (conversation.stage === 'confirm' ? 'awaiting_confirmation' : 'awaiting_clarification'),
    pending_confirmation: overrides.pending
      ? {
          id: overrides.pending.id,
          summary: overrides.pending.summary,
          expires_at: new Date(overrides.pending.expiresAt).toISOString(),
        }
      : null,
    suggested_replies: overrides.suggestions ?? [],
    draft: overrides.draft === undefined ? draftOf(conversation) : overrides.draft,
    trace_id: nextTrace('message'),
  });
}

function askForConfirmation(conversation: MockConversation, reply: string) {
  const text = TEXT[conversation.language];
  const taluka = conversation.taluka ?? '';
  const locality = conversation.locality ?? '';
  const pending: MockPending = {
    id: newId('confirmation'),
    summary: text.summary(conversation.description ?? '', taluka, locality),
    expiresAt: Date.now() + CONFIRMATION_TTL_MS,
    status: 'pending',
  };
  conversation.pending = pending;
  conversation.stage = 'confirm';
  return responseFor(conversation, reply, {
    pending,
    draft: { ...draftOf(conversation), missing_required: [] },
  });
}

function handOff(conversation: MockConversation) {
  const text = TEXT[conversation.language];
  conversation.stage = 'handedOff';
  conversation.pending = null;
  return responseFor(conversation, text.handoff, {
    state: 'handed_off',
    suggestions: [],
    draft: null,
  });
}

function processMessage(conversation: MockConversation, message: string) {
  const text = TEXT[conversation.language];

  if (isHumanRequest(message)) return handOff(conversation);

  if (conversation.stage === 'handedOff') {
    return responseFor(conversation, text.handoffAck, {
      state: 'handed_off',
      suggestions: [],
      draft: null,
    });
  }

  if (conversation.stage === 'filed') {
    return responseFor(conversation, text.alreadyFiled, {
      state: 'open',
      suggestions: [],
      draft: null,
    });
  }

  if (conversation.stage === 'start') {
    conversation.description = message;
    conversation.stage = 'ask';
    return responseFor(conversation, text.askBoth, { suggestions: text.suggestions });
  }

  if (conversation.stage === 'ask' || conversation.stage === 'askLocality') {
    if (conversation.stage === 'ask') {
      const parts = message
        .split(/[,，]/)
        .map((part) => part.trim())
        .filter(Boolean);
      if (parts.length >= 2) {
        conversation.taluka = parts[0] ?? null;
        conversation.locality = parts.slice(1).join(', ');
        return askForConfirmation(conversation, text.confirmIntro);
      }
      conversation.taluka = message;
      conversation.stage = 'askLocality';
      return responseFor(conversation, text.askLocality(message));
    }
    conversation.locality = message;
    return askForConfirmation(conversation, text.confirmIntro);
  }

  if (conversation.stage === 'confirm') {
    const pending = conversation.pending;
    if (pending && pending.status === 'pending' && Date.now() > pending.expiresAt) {
      pending.status = 'expired';
      conversation.pending = null;
      conversation.stage = 'change';
      return responseFor(conversation, text.expired, {
        state: 'awaiting_clarification',
        draft: draftOf(conversation),
      });
    }
    if (isChangeRequest(message)) {
      if (pending) pending.status = 'cancelled';
      conversation.pending = null;
      conversation.stage = 'change';
      return responseFor(conversation, text.cancelled, {
        state: 'awaiting_clarification',
        draft: draftOf(conversation),
      });
    }
    return responseFor(conversation, text.useButtons, {
      pending: pending?.status === 'pending' ? pending : null,
      draft: { ...draftOf(conversation), missing_required: [] },
    });
  }

  // stage === 'change': the next message replaces the description and asks again.
  conversation.description = message;
  return askForConfirmation(conversation, text.updated);
}

function rateLimitProblem(now: number) {
  const lastDay = messageTimes.filter((at) => now - at < DAY_MS);
  const lastMinute = lastDay.filter((at) => now - at < MINUTE_MS);
  if (lastMinute.length >= MAX_PER_MINUTE) {
    const oldest = lastMinute[0] ?? now;
    const wait = Math.max(1, Math.ceil((MINUTE_MS - (now - oldest)) / 1000));
    return problem(
      429,
      'RATE_LIMITED',
      'Too many messages',
      'You have sent too many messages this minute. Try again shortly.',
      nextTrace('rate-minute'),
      wait,
    );
  }
  if (lastDay.length >= MAX_PER_DAY) {
    const oldest = lastDay[0] ?? now;
    const wait = Math.max(1, Math.ceil((DAY_MS - (now - oldest)) / 1000));
    return problem(
      429,
      'RATE_LIMITED',
      'Too many messages',
      'You have sent too many messages today. Try again later.',
      nextTrace('rate-day'),
      wait,
    );
  }
  return null;
}

export const assistantHandlers = [
  http.post('*/v1/assistant/messages', async ({ request }) => {
    if (!authenticated()) {
      return problem(
        401,
        'UNAUTHENTICATED',
        'Authentication required',
        'No active session. Sign in to continue.',
        nextTrace('messages-401'),
      );
    }
    const body = await readJson(request);
    const message = typeof body?.message === 'string' ? body.message.trim() : '';
    if (!body || !message || message.length > MAX_MESSAGE_LENGTH) {
      return problem(
        422,
        'VALIDATION_ERROR',
        'Check the message',
        'message must be between 1 and 4000 characters.',
        nextTrace('messages-validation'),
      );
    }

    const now = Date.now();
    const limited = rateLimitProblem(now);
    if (limited) return limited;

    let conversation: MockConversation | undefined;
    if (body.conversation_id !== undefined) {
      if (typeof body.conversation_id !== 'string') {
        return problem(
          422,
          'VALIDATION_ERROR',
          'Check the conversation',
          'conversation_id must be a string.',
          nextTrace('messages-conversation'),
        );
      }
      conversation = conversations.get(body.conversation_id);
      if (!conversation) {
        return problem(
          404,
          'NOT_FOUND',
          'Conversation not found',
          'That conversation does not exist.',
          nextTrace('messages-404'),
        );
      }
    } else {
      conversation = {
        id: newId('conversation'),
        language: languageFrom(request),
        stage: 'start',
        description: null,
        taluka: null,
        locality: null,
        pending: null,
        complaintId: null,
      };
      conversations.set(conversation.id, conversation);
    }

    messageTimes.push(now);
    messageTimes = messageTimes.filter((at) => now - at < DAY_MS);
    return processMessage(conversation, message);
  }),

  http.post('*/v1/assistant/confirmations/:id', async ({ params, request }) => {
    if (!authenticated()) {
      return problem(
        401,
        'UNAUTHENTICATED',
        'Authentication required',
        'No active session. Sign in to continue.',
        nextTrace('confirm-401'),
      );
    }
    const body = await readJson(request);
    const decision = body?.decision;
    if (decision !== 'confirm' && decision !== 'cancel') {
      return problem(
        422,
        'VALIDATION_ERROR',
        'Check the decision',
        'decision must be confirm or cancel.',
        nextTrace('confirm-validation'),
      );
    }

    const confirmationId = String(params.id);
    const conversation = [...conversations.values()].find(
      (item) => item.pending?.id === confirmationId,
    );
    const pending = conversation?.pending;
    if (!conversation || !pending) {
      return problem(
        404,
        'NOT_FOUND',
        'Confirmation not found',
        'That confirmation does not exist.',
        nextTrace('confirm-404'),
      );
    }
    if (pending.status !== 'pending') {
      return problem(
        409,
        'CONFLICT',
        'Confirmation not pending',
        'This confirmation has already been used or cancelled.',
        nextTrace('confirm-used'),
      );
    }
    if (Date.now() > pending.expiresAt) {
      pending.status = 'expired';
      conversation.pending = null;
      conversation.stage = 'change';
      return problem(
        409,
        'CONFLICT',
        'Confirmation expired',
        'This confirmation has expired. Nothing was filed.',
        nextTrace('confirm-expired'),
      );
    }

    if (decision === 'cancel') {
      pending.status = 'cancelled';
      conversation.pending = null;
      conversation.stage = 'change';
      return HttpResponse.json({ status: 'cancelled', trace_id: nextTrace('cancel') });
    }

    pending.status = 'confirmed';
    conversation.pending = null;
    conversation.stage = 'filed';
    const complaint = buildComplaint(conversation, Date.now());
    conversation.complaintId = complaint.public_id;
    return HttpResponse.json({
      status: 'confirmed',
      result: { public_id: complaint.public_id, status: 'submitted' },
      trace_id: nextTrace('confirm'),
    });
  }),

  http.get('*/v1/complaints/:publicId', ({ params }) => {
    if (!authenticated()) {
      return problem(
        401,
        'UNAUTHENTICATED',
        'Authentication required',
        'No active session. Sign in to continue.',
        nextTrace('complaint-401'),
      );
    }
    const publicId = String(params.publicId);
    const complaint = complaints.get(publicId);
    if (!complaint) {
      return problem(
        404,
        'NOT_FOUND',
        'Complaint not found',
        'We could not find that complaint.',
        nextTrace('complaint-404'),
      );
    }
    const filedAt = new Date(complaint.filed_at).getTime();
    return HttpResponse.json({
      public_id: complaint.public_id,
      status: complaint.status,
      status_label: statusLabelFor(complaint.status),
      category_label: complaint.category_label,
      department_name: complaint.department_name,
      filed_at: complaint.filed_at,
      last_update_at: complaint.last_update_at,
      sla_due_at: addDays(filedAt, 7),
      assigned: complaint.status !== 'submitted' && complaint.status !== 'triaged',
      promises: complaint.promises,
      timeline: complaint.timeline,
      sealed: false,
    });
  }),

  // GET /v1/me/complaints (list, with status_filter / limit / cursor).
  http.get('*/v1/me/complaints', ({ request }) => {
    if (!authenticated()) {
      return problem(
        401,
        'UNAUTHENTICATED',
        'Authentication required',
        'No active session. Sign in to continue.',
        nextTrace('list-401'),
      );
    }
    const url = new URL(request.url);
    const filter = url.searchParams.get('status_filter') ?? 'all';
    if (filter !== 'all' && filter !== 'open' && filter !== 'closed') {
      return problem(
        422,
        'VALIDATION_ERROR',
        'Check the filter',
        'status_filter must be open, closed or all.',
        nextTrace('list-filter'),
      );
    }
    const rawLimit = Number(url.searchParams.get('limit') ?? 10);
    const limit = Math.min(20, Math.max(1, Number.isFinite(rawLimit) ? Math.floor(rawLimit) : 10));
    const cursor = url.searchParams.get('cursor');
    const start = cursor ? Number.parseInt(cursor, 10) : 0;
    if (!Number.isInteger(start) || start < 0) {
      return problem(
        422,
        'VALIDATION_ERROR',
        'Check the cursor',
        'cursor must be a non-negative integer.',
        nextTrace('list-cursor'),
      );
    }
    const sorted = [...complaints.values()].sort(
      (a, b) => b.filed_at.localeCompare(a.filed_at) || b.public_id.localeCompare(a.public_id),
    );
    const visible = sorted.filter((complaint) => {
      if (filter === 'closed') return complaint.status === 'closed';
      if (filter === 'open') return complaint.status !== 'closed';
      return true;
    });
    const items = visible.slice(start, start + limit).map((complaint) => ({
      public_id: complaint.public_id,
      category_label: complaint.category_label,
      // The list contract only guarantees status_label; the status key is extra
      // and lets the list colour the pill. The UI never derives a status from the label.
      status: complaint.status,
      status_label: statusLabelFor(complaint.status),
      filed_at: complaint.filed_at,
      last_update_at: complaint.last_update_at,
    }));
    const next = start + limit;
    return HttpResponse.json({
      items,
      next_cursor: next < visible.length ? String(next) : null,
    });
  }),

  // POST /v1/complaints/{public_id}/confirm.
  http.post('*/v1/complaints/:publicId/confirm', async ({ params, request }) => {
    if (!authenticated()) {
      return problem(
        401,
        'UNAUTHENTICATED',
        'Authentication required',
        'No active session. Sign in to continue.',
        nextTrace('confirm-401'),
      );
    }
    const body = await readJson(request);
    if (!body || typeof body.fixed !== 'boolean') {
      return problem(
        422,
        'VALIDATION_ERROR',
        'Check the request',
        'fixed must be true or false.',
        nextTrace('confirm-validation'),
      );
    }
    const publicId = String(params.publicId);
    const complaint = complaints.get(publicId);
    if (!complaint) {
      return problem(
        404,
        'NOT_FOUND',
        'Complaint not found',
        'We could not find that complaint.',
        nextTrace('confirm-404'),
      );
    }
    // Citizen transition guard (schema.sql status_transitions).
    if (complaint.status === 'resolved_pending_confirmation') {
      const fixed = body.fixed;
      const at = Date.now();
      complaint.status = fixed ? 'closed' : 'reopened';
      appendTimeline(complaint, fixed ? 'Resolved' : 'Reopened', at);
      return HttpResponse.json({
        public_id: complaint.public_id,
        new_status: complaint.status,
        escalated: false,
      });
    }
    if (complaint.status === 'closed' && !body.fixed) {
      const at = Date.now();
      complaint.status = 'reopened';
      appendTimeline(complaint, 'Reopened', at);
      return HttpResponse.json({
        public_id: complaint.public_id,
        new_status: complaint.status,
        escalated: false,
      });
    }
    return problem(
      409,
      'CONFLICT',
      'This action is not allowed for this complaint',
      'That status does not allow this action.',
      nextTrace('confirm-conflict'),
    );
  }),

  // POST /v1/complaints/{public_id}/messages (add information).
  http.post('*/v1/complaints/:publicId/messages', async ({ params, request }) => {
    if (!authenticated()) {
      return problem(
        401,
        'UNAUTHENTICATED',
        'Authentication required',
        'No active session. Sign in to continue.',
        nextTrace('info-401'),
      );
    }
    const body = await readJson(request);
    if (
      !body ||
      typeof body.note !== 'string' ||
      body.note.trim().length === 0 ||
      body.note.length > 1500
    ) {
      return problem(
        422,
        'VALIDATION_ERROR',
        'Check the request',
        'note must be a non-empty string of at most 1500 characters.',
        nextTrace('info-validation'),
      );
    }
    const publicId = String(params.publicId);
    const complaint = complaints.get(publicId);
    if (!complaint) {
      return problem(
        404,
        'NOT_FOUND',
        'Complaint not found',
        'We could not find that complaint.',
        nextTrace('info-404'),
      );
    }
    if (['closed', 'rejected', 'draft'].includes(complaint.status)) {
      return problem(
        409,
        'CONFLICT',
        'This action is not allowed for this complaint',
        'That status does not allow adding information.',
        nextTrace('info-conflict'),
      );
    }
    const at = Date.now();
    if (complaint.status === 'awaiting_info') {
      complaint.status = 'in_progress';
    }
    appendTimeline(complaint, String(body.note).trim(), at);
    return HttpResponse.json({
      public_id: complaint.public_id,
      status: complaint.status,
      event_id: `evt_${sequence}_${Date.now().toString(36)}`,
    });
  }),
];
