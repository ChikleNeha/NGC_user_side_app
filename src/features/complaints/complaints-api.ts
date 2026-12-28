import { api, type PublicId } from '@/lib/api';

/**
 * Complaint contracts from the backend spec:
 * - lookup_complaint §9.2 (lines 534-541) and GET /v1/complaints/{public_id} (line 1331)
 * - list_my_complaints §9.2 (lines 543-549)
 * - add_complaint_info §9.2 (lines 602-608)
 * - confirm_resolution §9.2 (lines 610-617) and the example at lines 1333-1340
 *
 * Only fields named in those sections are typed or sent. The list's `status` key is optional:
 * the spec guarantees `status_label` only, so the pill stays neutral when the key is absent.
 */

export type ComplaintListFilter = 'all' | 'open' | 'closed';

export interface ComplaintPromise {
  kind: string;
  text: string;
  due_at: string | null;
  status: 'pending' | 'kept' | 'broken' | string;
}

export interface ComplaintTimelineItem {
  at: string;
  label: string;
}

export interface ComplaintDetail {
  public_id: PublicId | string;
  status: string;
  status_label: string;
  category_label: string;
  department_name: string;
  filed_at: string;
  last_update_at: string | null;
  sla_due_at: string | null;
  assigned: boolean;
  promises: ComplaintPromise[];
  timeline: ComplaintTimelineItem[];
  sealed: boolean;
}

export interface ComplaintListItem {
  public_id: PublicId | string;
  category_label: string;
  status_label: string;
  /** Not guaranteed by the list contract; present only when the backend includes it. */
  status?: string;
  filed_at: string;
  last_update_at: string | null;
}

export interface ComplaintListResponse {
  items: ComplaintListItem[];
  next_cursor: string | null;
}

export interface ComplaintListParams {
  filter: ComplaintListFilter;
  cursor?: string | null;
  limit?: number;
}

export interface ConfirmResolutionInput {
  fixed: boolean;
  comment?: string;
}

export interface ConfirmResolutionResult {
  public_id: PublicId | string;
  new_status: 'closed' | 'reopened';
  escalated: boolean;
}

/** add_complaint_info accepts optional attachment_ids; this phase has no upload contract. */
export interface AddComplaintInfoInput {
  note?: string;
  attachment_ids?: string[];
}

export interface AddComplaintInfoResult {
  public_id: PublicId | string;
  status: string;
  event_id: string | number;
}

interface JsonRecord {
  [key: string]: unknown;
}

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function optionalText(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function mapPromise(value: unknown): ComplaintPromise | null {
  if (!isRecord(value) || typeof value.text !== 'string') return null;
  return {
    kind: text(value.kind),
    text: value.text,
    due_at: optionalText(value.due_at),
    status: text(value.status, 'pending'),
  };
}

function mapTimelineItem(value: unknown): ComplaintTimelineItem | null {
  if (!isRecord(value) || typeof value.at !== 'string' || typeof value.label !== 'string') {
    return null;
  }
  return { at: value.at, label: value.label };
}

/** Maps the response into the field names the rest of the app uses. */
export function mapComplaintDetail(raw: unknown): ComplaintDetail {
  if (!isRecord(raw)) throw new Error('The complaint response was empty.');
  return {
    public_id: text(raw.public_id),
    status: text(raw.status),
    status_label: text(raw.status_label),
    category_label: text(raw.category_label),
    department_name: text(raw.department_name),
    filed_at: text(raw.filed_at),
    last_update_at: optionalText(raw.last_update_at),
    sla_due_at: optionalText(raw.sla_due_at),
    assigned: raw.assigned === true,
    promises: Array.isArray(raw.promises)
      ? raw.promises.map(mapPromise).filter((item): item is ComplaintPromise => item !== null)
      : [],
    timeline: Array.isArray(raw.timeline)
      ? raw.timeline
          .map(mapTimelineItem)
          .filter((item): item is ComplaintTimelineItem => item !== null)
      : [],
    sealed: raw.sealed === true,
  };
}

function mapComplaintListItem(value: unknown): ComplaintListItem | null {
  if (!isRecord(value) || typeof value.public_id !== 'string' || value.public_id.length === 0) {
    return null;
  }
  const status = optionalString(value.status);
  const item: ComplaintListItem = {
    public_id: value.public_id,
    category_label: text(value.category_label),
    status_label: text(value.status_label),
    filed_at: text(value.filed_at),
    last_update_at: optionalText(value.last_update_at),
  };
  if (status !== undefined) item.status = status;
  return item;
}

export function mapComplaintList(raw: unknown): ComplaintListResponse {
  if (!isRecord(raw) || !Array.isArray(raw.items)) {
    throw new Error('The complaints response was empty.');
  }
  return {
    items: raw.items
      .map(mapComplaintListItem)
      .filter((item): item is ComplaintListItem => item !== null),
    next_cursor: optionalText(raw.next_cursor),
  };
}

export function mapConfirmResolution(raw: unknown): ConfirmResolutionResult {
  if (
    !isRecord(raw) ||
    typeof raw.public_id !== 'string' ||
    (raw.new_status !== 'closed' && raw.new_status !== 'reopened') ||
    typeof raw.escalated !== 'boolean'
  ) {
    throw new Error('The confirmation response was not in the expected format.');
  }
  return {
    public_id: raw.public_id,
    new_status: raw.new_status,
    escalated: raw.escalated,
  };
}

export function mapAddComplaintInfo(raw: unknown): AddComplaintInfoResult {
  if (
    !isRecord(raw) ||
    typeof raw.public_id !== 'string' ||
    typeof raw.status !== 'string' ||
    (typeof raw.event_id !== 'string' && typeof raw.event_id !== 'number')
  ) {
    throw new Error('The add information response was not in the expected format.');
  }
  return { public_id: raw.public_id, status: raw.status, event_id: raw.event_id };
}

/** GET /v1/me/complaints. Newest first; filters are open, closed or all. */
export async function listMyComplaints(
  params: ComplaintListParams,
): Promise<ComplaintListResponse> {
  const raw = await api.get<unknown>('/v1/me/complaints', {
    query: {
      status_filter: params.filter,
      limit: params.limit ?? 10,
      cursor: params.cursor ?? undefined,
    },
  });
  return mapComplaintList(raw);
}

/** GET /v1/complaints/{public_id}. No cache: status must be fresh. */
export async function getComplaintDetail(publicId: string): Promise<ComplaintDetail> {
  const raw = await api.get<unknown>(`/v1/complaints/${encodeURIComponent(publicId)}`);
  return mapComplaintDetail(raw);
}

/** POST /v1/complaints/{public_id}/confirm. */
export async function confirmResolution(
  publicId: string,
  input: ConfirmResolutionInput,
): Promise<ConfirmResolutionResult> {
  const comment = input.comment?.trim();
  const raw = await api.post<unknown>(
    `/v1/complaints/${encodeURIComponent(publicId)}/confirm`,
    {
      fixed: input.fixed,
      ...(comment ? { comment } : {}),
    },
    { timeoutMs: 5_000 },
  );
  return mapConfirmResolution(raw);
}

/** POST /v1/complaints/{public_id}/messages. Empty optional fields are omitted. */
export async function addComplaintInfo(
  publicId: string,
  input: AddComplaintInfoInput,
): Promise<AddComplaintInfoResult> {
  const note = input.note?.trim();
  const attachmentIds = input.attachment_ids?.filter((id) => id.length > 0) ?? [];
  const raw = await api.post<unknown>(
    `/v1/complaints/${encodeURIComponent(publicId)}/messages`,
    {
      ...(note ? { note } : {}),
      ...(attachmentIds.length > 0 ? { attachment_ids: attachmentIds } : {}),
    },
    { timeoutMs: 5_000 },
  );
  return mapAddComplaintInfo(raw);
}

export const complaintQueryKey = (publicId: string | null | undefined) =>
  ['complaint', publicId ?? 'none'] as const;

/** Prefix for every filtered list, so a mutation can invalidate all of them at once. */
export const complaintListsQueryKey = ['complaints', 'list'] as const;

export const complaintListQueryKey = (filter: ComplaintListFilter) =>
  [...complaintListsQueryKey, filter] as const;
