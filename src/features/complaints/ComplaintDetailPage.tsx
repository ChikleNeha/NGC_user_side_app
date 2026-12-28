import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Copy, Eye, EyeOff, LoaderCircle, Lock } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { ErrorState } from '@/components/ui/error-state';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusChip } from '@/components/ui/status-chip';
import { useAuth } from '@/features/auth/auth-context';
import { copyText } from '@/lib/device/clipboard';
import { formatDate, formatDateTime, formatRelativeTime, isLanguage } from '@/lib/i18n';
import { ApiError } from '@/lib/api/client';
import {
  addComplaintInfo,
  complaintListsQueryKey,
  complaintQueryKey,
  confirmResolution,
  type ComplaintDetail,
} from './complaints-api';
import { PromiseList } from './PromiseList';
import { decodePublicRef } from './ref';
import { complaintCapabilities, complaintStatusTone, isWithinReopenWindow } from './status';
import { useComplaintDetail } from './use-complaint-detail';

const MAX_NOTE_LENGTH = 1500;
const MAX_COMMENT_LENGTH = 500;

type DialogKind = 'addInfo' | 'confirm' | 'reopen' | null;

function BackLink() {
  const { t } = useTranslation();
  return (
    <Link
      to="/complaints"
      className="inline-flex min-h-12 items-center gap-2 rounded-input text-body font-semibold text-link transition-colors duration-150 ease-out hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link"
    >
      <ArrowLeft aria-hidden="true" className="size-5" strokeWidth={2} />
      {t('complaints.detail.back')}
    </Link>
  );
}

function SignInButton() {
  const { t } = useTranslation();
  const { requireAuth } = useAuth();
  return (
    <Button className="mt-5" onClick={() => void requireAuth()}>
      {t('complaints.signIn')}
    </Button>
  );
}

function DetailRow({ label, value }: { label: string; value: string | null }) {
  if (value === null) return null;
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0">
      <dt className="text-small text-muted">{label}</dt>
      <dd className="text-body text-ink">{value}</dd>
    </div>
  );
}

function ReferenceNumber({ publicId }: { publicId: string }) {
  const { t } = useTranslation();
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    const copiedOk = await copyText(publicId);
    setCopied(copiedOk);
  }

  return (
    <div data-slot="reference-number" className="border-t border-line pt-4">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-expanded={revealed}
        onClick={() => {
          setRevealed((current) => !current);
          setCopied(false);
        }}
      >
        {revealed ? (
          <EyeOff aria-hidden="true" className="size-[1.125rem]" />
        ) : (
          <Eye aria-hidden="true" className="size-[1.125rem]" />
        )}
        {revealed ? t('complaints.detail.referenceHide') : t('complaints.detail.referenceShow')}
      </Button>
      {revealed ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <output
            data-slot="reference-value"
            className="rounded-input border border-line bg-paper px-3 py-2 font-mono text-body break-all text-ink"
          >
            {publicId}
          </output>
          <Button type="button" variant="secondary" size="sm" onClick={() => void handleCopy()}>
            <Copy aria-hidden="true" className="size-[1.125rem]" />
            {t('complaints.detail.copy')}
          </Button>
          <span role="status" aria-live="polite" className="min-h-6 text-small text-ink">
            {copied ? t('complaints.detail.copied') : ''}
          </span>
        </div>
      ) : null}
    </div>
  );
}

function Timeline({ detail }: { detail: ComplaintDetail }) {
  const { t, i18n } = useTranslation();
  const language = isLanguage(i18n.language) ? i18n.language : 'en';
  // Newest at the top no matter what order the server used; unreadable dates
  // keep their original position instead of being dropped.
  const entries = detail.timeline
    .map((entry, index) => ({ entry, index, at: Date.parse(entry.at) }))
    .sort(
      (a, b) =>
        (Number.isNaN(a.at) ? 1 : 0) - (Number.isNaN(b.at) ? 1 : 0) ||
        (Number.isNaN(a.at) || Number.isNaN(b.at) ? 0 : b.at - a.at) ||
        a.index - b.index,
    )
    .slice(0, 10)
    .map(({ entry }) => entry);

  if (entries.length === 0) {
    return <p className="text-body text-muted">{t('complaints.detail.noTimeline')}</p>;
  }

  return (
    <ol data-slot="timeline" className="flex flex-col">
      {entries.map((entry, index) => (
        <li
          key={`${entry.at}-${index}`}
          data-slot="timeline-entry"
          className="relative flex gap-3 pb-5 last:pb-0"
        >
          {index > 0 ? (
            <span
              aria-hidden="true"
              className="absolute top-4 left-[7px] h-[calc(100%-16px)] w-px bg-line"
            />
          ) : null}
          <span
            aria-hidden="true"
            className={
              index === 0
                ? 'mt-1.5 size-[15px] shrink-0 rounded-full border-[3px] border-ink bg-ink'
                : 'mt-1.5 size-[15px] shrink-0 rounded-full border-[3px] border-line bg-surface'
            }
          />
          <div className="min-w-0">
            <p className="text-pretty-wrap text-body text-ink">{entry.label}</p>
            <p className="text-small text-muted tabular-nums">
              {formatDateTime(entry.at, language)}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}

function AddInfoDialog({
  open,
  onOpenChange,
  publicId,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  publicId: string;
  onSuccess: () => void;
}) {
  const { t } = useTranslation();
  const { withAuthRetry } = useAuth();
  const [note, setNote] = useState('');
  const [failed, setFailed] = useState(false);

  const mutation = useMutation({
    mutationFn: (input: string) => withAuthRetry(() => addComplaintInfo(publicId, { note: input })),
    onSuccess: () => {
      setNote('');
      setFailed(false);
      onOpenChange(false);
      onSuccess();
    },
    onError: () => setFailed(true),
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = note.trim();
    if (trimmed.length === 0) return;
    mutation.mutate(trimmed);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')}>
        <DialogTitle>{t('complaints.detail.actions.addInfoDialogTitle')}</DialogTitle>
        <DialogDescription>
          {t('complaints.detail.actions.addInfoDialogDescription')}
        </DialogDescription>
        <form onSubmit={handleSubmit} className="mt-5">
          <label htmlFor="add-info-note" className="text-small font-semibold text-ink">
            {t('complaints.detail.actions.addInfoNoteLabel')}
          </label>
          <textarea
            id="add-info-note"
            data-slot="add-info-note"
            rows={4}
            value={note}
            maxLength={MAX_NOTE_LENGTH}
            onChange={(event) => setNote(event.target.value)}
            aria-describedby="add-info-note-hint"
            className="mt-2 min-h-24 w-full resize-y rounded-input border border-line bg-surface px-4 py-3 text-body text-ink transition-[border-color] duration-150 ease-out placeholder:text-muted/80 hover:border-ink/35 focus-visible:border-link focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link"
          />
          <p id="add-info-note-hint" className="mt-1.5 text-small text-muted">
            {t('complaints.detail.actions.addInfoNoteHint')}
          </p>
          {failed ? (
            <p role="alert" className="mt-3 text-small font-semibold text-danger">
              {t('complaints.detail.error')}
            </p>
          ) : null}
          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
              disabled={mutation.isPending}
            >
              {t('complaints.detail.actions.reopenCancel')}
            </Button>
            <Button type="submit" disabled={mutation.isPending || note.trim().length === 0}>
              {mutation.isPending ? (
                <LoaderCircle aria-hidden="true" className="size-5 motion-safe:animate-spin" />
              ) : null}
              {t('complaints.detail.actions.addInfoSubmit')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ConfirmDialog({
  open,
  onOpenChange,
  publicId,
  /** confirm: answer the "Is it fixed?" question; reopen: dispute a closed complaint. */
  kind,
  fixed,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  publicId: string;
  kind: 'confirm' | 'reopen';
  fixed: boolean;
  onSuccess: (escalated: boolean) => void;
}) {
  const { t } = useTranslation();
  const { withAuthRetry } = useAuth();
  const [comment, setComment] = useState('');
  const [failed, setFailed] = useState(false);
  const [conflict, setConflict] = useState(false);

  const mutation = useMutation({
    mutationFn: (inputComment: string) =>
      withAuthRetry(() =>
        confirmResolution(publicId, { fixed, ...(inputComment ? { comment: inputComment } : {}) }),
      ),
    onSuccess: (result) => {
      setComment('');
      setFailed(false);
      setConflict(false);
      onOpenChange(false);
      onSuccess(result.escalated);
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        setConflict(true);
      } else {
        setFailed(true);
      }
    },
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate(comment.trim());
  }

  // The dialog restates the question the citizen just chose an answer to.
  const title =
    kind === 'reopen'
      ? t('complaints.detail.actions.stillNotFixed')
      : t('complaints.detail.actions.confirmTitle');
  const description =
    kind === 'reopen'
      ? t('complaints.detail.actions.reopenDialogDescription')
      : t('complaints.detail.actions.confirmDialogDescription');
  const submitLabel =
    kind === 'reopen'
      ? t('complaints.detail.actions.reopenYes')
      : fixed
        ? t('complaints.detail.actions.confirmSubmit')
        : t('complaints.detail.actions.confirmNo');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')}>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
        <form onSubmit={handleSubmit} className="mt-5">
          <label htmlFor="confirm-comment" className="text-small font-semibold text-ink">
            {t('complaints.detail.actions.confirmCommentLabel')}
          </label>
          <textarea
            id="confirm-comment"
            data-slot="confirm-comment"
            rows={3}
            value={comment}
            maxLength={MAX_COMMENT_LENGTH}
            onChange={(event) => setComment(event.target.value)}
            aria-describedby="confirm-comment-hint"
            className="mt-2 min-h-20 w-full resize-y rounded-input border border-line bg-surface px-4 py-3 text-body text-ink transition-[border-color] duration-150 ease-out placeholder:text-muted/80 hover:border-ink/35 focus-visible:border-link focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link"
          />
          <p id="confirm-comment-hint" className="mt-1.5 text-small text-muted">
            {t('complaints.detail.actions.confirmCommentHint')}
          </p>
          {conflict ? (
            <p role="alert" className="mt-3 text-small font-semibold text-danger">
              {t('complaints.detail.conflict')}
            </p>
          ) : null}
          {failed ? (
            <p role="alert" className="mt-3 text-small font-semibold text-danger">
              {t('complaints.detail.error')}
            </p>
          ) : null}
          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
              disabled={mutation.isPending}
            >
              {t('complaints.detail.actions.reopenCancel')}
            </Button>
            <Button
              type="submit"
              variant={fixed ? 'hero' : 'primary'}
              disabled={mutation.isPending}
            >
              {mutation.isPending ? (
                <LoaderCircle aria-hidden="true" className="size-5 motion-safe:animate-spin" />
              ) : null}
              {submitLabel}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ActionPanel({
  detail,
  onAction,
}: {
  detail: ComplaintDetail;
  onAction: (kind: DialogKind, fixed?: boolean) => void;
}) {
  const { t } = useTranslation();
  const capabilities = complaintCapabilities(detail.status);

  if (!capabilities.canConfirm && !capabilities.canDispute && !capabilities.canAddInfo) {
    return null;
  }

  return (
    <Card data-slot="action-panel" className="p-5 md:p-6">
      <h2 className="text-h2 text-balance text-ink">
        {capabilities.canConfirm
          ? t('complaints.detail.actions.confirmTitle')
          : capabilities.canDispute
            ? t('complaints.detail.actions.stillNotFixed')
            : t('complaints.detail.actions.addInfoTitle')}
      </h2>
      <div className="mt-4 flex flex-col gap-2.5">
        {capabilities.canConfirm ? (
          <>
            <Button
              variant="hero"
              size="lg"
              onClick={() => onAction('confirm', true)}
              className="w-full"
            >
              {t('complaints.detail.actions.confirmYes')}
            </Button>
            <Button
              variant="secondary"
              size="lg"
              onClick={() => onAction('confirm', false)}
              className="w-full"
            >
              {t('complaints.detail.actions.confirmNo')}
            </Button>
          </>
        ) : null}
        {capabilities.canDispute && isWithinReopenWindow(detail.last_update_at) ? (
          <Button
            variant="secondary"
            size="lg"
            onClick={() => onAction('reopen', false)}
            className="w-full"
          >
            {t('complaints.detail.actions.reopenYes')}
          </Button>
        ) : null}
        {capabilities.canAddInfo ? (
          <Button
            variant="secondary"
            size="lg"
            onClick={() => onAction('addInfo')}
            className="w-full"
          >
            {t('complaints.detail.actions.addInfoButton')}
          </Button>
        ) : null}
      </div>
    </Card>
  );
}

function ComplaintDetailBody({
  detail,
  onAction,
}: {
  detail: ComplaintDetail;
  onAction: (kind: DialogKind, fixed?: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const language = isLanguage(i18n.language) ? i18n.language : 'en';

  return (
    <div className="flex flex-col gap-5">
      {/* Any action comes first, on mobile and desktop alike. */}
      <ActionPanel detail={detail} onAction={onAction} />

      {/* Desktop (lg up): Details on the left, Progress on the right. */}
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
        <Card className="w-full lg:w-1/2">
          <CardHeader>
            <CardTitle>{t('complaints.detail.details')}</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="divide-y divide-line">
              <DetailRow
                label={t('complaints.detail.rows.department')}
                value={detail.department_name || null}
              />
              <DetailRow
                label={t('complaints.detail.rows.filed')}
                value={formatDate(detail.filed_at, language)}
              />
              <DetailRow
                label={t('complaints.detail.rows.lastUpdate')}
                value={
                  detail.last_update_at ? formatRelativeTime(detail.last_update_at, language) : null
                }
              />
              <DetailRow
                label={t('complaints.detail.rows.expectedBy')}
                value={detail.sla_due_at ? formatDate(detail.sla_due_at, language) : null}
              />
              <DetailRow
                label={t('complaints.detail.rows.assignedLabel')}
                value={
                  detail.assigned
                    ? t('complaints.detail.rows.assigned')
                    : t('complaints.detail.rows.notAssigned')
                }
              />
            </dl>

            <div className="mt-6 border-t border-line pt-4">
              <h3 className="text-body font-semibold text-ink">
                {t('complaints.detail.promises')}
              </h3>
              <PromiseList
                promises={detail.promises}
                ariaLabel={t('complaints.detail.promises')}
                className="mt-2"
              />
            </div>

            <div className="mt-6">
              <ReferenceNumber publicId={detail.public_id} />
            </div>
          </CardContent>
        </Card>

        <Card className="w-full lg:w-1/2">
          <CardHeader>
            <CardTitle>{t('complaints.detail.progress')}</CardTitle>
          </CardHeader>
          <CardContent>
            {detail.sealed ? (
              <p className="flex items-start gap-2.5 text-body text-muted">
                <Lock aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
                {t('complaints.detail.sealedNote')}
              </p>
            ) : null}
            <Timeline detail={detail} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export function ComplaintDetailPage() {
  const { t } = useTranslation();
  const { ref } = useParams<{ ref: string }>();
  const { status: authStatus } = useAuth();
  const queryClient = useQueryClient();
  const publicId = decodePublicRef(ref ?? null);

  const query = useComplaintDetail(publicId, authStatus === 'authenticated');
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [dialogFixed, setDialogFixed] = useState(false);
  /** Brief confirmation shown after a successful action; escalation is called out. */
  const [notice, setNotice] = useState<'success' | 'escalated' | null>(null);

  function invalidate() {
    if (publicId) {
      void queryClient.invalidateQueries({ queryKey: complaintQueryKey(publicId) });
    }
    void queryClient.invalidateQueries({ queryKey: complaintListsQueryKey });
  }

  function openDialog(kind: DialogKind, fixed?: boolean) {
    setNotice(null);
    setDialogFixed(fixed ?? false);
    setDialog(kind);
  }

  function handleActionSuccess(escalated?: boolean) {
    setNotice(escalated ? 'escalated' : 'success');
    invalidate();
  }

  if (publicId === null) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 md:py-12">
        <BackLink />
        {/* Neutral heading until the category is known; the ref itself is never printed. */}
        <h1 className="mt-4 text-h1 text-ink">{t('pages.complaint.title')}</h1>
        <div className="mt-6">
          <ErrorState description={t('complaints.detail.invalidRef')} />
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 md:py-12">
      <BackLink />

      {authStatus === 'checking' ||
      (authStatus === 'authenticated' && query.isPending && !query.data) ? (
        <>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-h1 text-ink">{t('pages.complaint.title')}</h1>
          </div>
          <div className="mt-6" aria-busy="true">
            <p role="status" className="text-body text-muted">
              {t('complaints.detail.loading')}
            </p>
            <div className="mt-4 space-y-3" aria-hidden="true">
              <Skeleton className="h-8 w-2/3" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          </div>
        </>
      ) : query.isError && !query.data ? (
        <>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-h1 text-ink">{t('pages.complaint.title')}</h1>
          </div>
          <div className="mt-6">
            <ErrorState
              error={query.error}
              title={t('complaints.detail.error')}
              onRetry={() => void query.refetch()}
              retryLabel={t('complaints.detail.retry')}
            />
          </div>
        </>
      ) : query.data ? (
        <>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-h1 text-balance text-ink">{query.data.category_label}</h1>
            <div className="flex flex-wrap items-center gap-2">
              <StatusChip tone={complaintStatusTone(query.data.status)}>
                {query.data.status_label}
              </StatusChip>
              {complaintCapabilities(query.data.status).isReviewing ? (
                <span className="text-small text-muted">
                  {t('complaints.detail.statusReviewing')}
                </span>
              ) : null}
            </div>
          </div>

          {notice ? (
            <p
              role="status"
              aria-live="polite"
              className="mt-3 rounded-input bg-success-bg px-4 py-3 text-body text-success"
            >
              {notice === 'escalated'
                ? t('complaints.detail.actionEscalated')
                : t('complaints.detail.actionSuccess')}
            </p>
          ) : null}

          <div className="mt-6">
            <ComplaintDetailBody detail={query.data} onAction={openDialog} />
          </div>
        </>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-h1 text-ink">{t('pages.complaint.title')}</h1>
          </div>
          <div className="mt-6">
            <p className="text-body text-muted">{t('complaints.detail.signInPrompt')}</p>
            <SignInButton />
          </div>
        </>
      )}

      {publicId && dialog === 'addInfo' ? (
        <AddInfoDialog
          open
          onOpenChange={(open) => {
            if (!open) setDialog(null);
          }}
          publicId={publicId}
          onSuccess={() => handleActionSuccess()}
        />
      ) : null}
      {publicId && (dialog === 'confirm' || dialog === 'reopen') ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) setDialog(null);
          }}
          publicId={publicId}
          kind={dialog === 'reopen' ? 'reopen' : 'confirm'}
          fixed={dialog === 'confirm' ? dialogFixed : false}
          onSuccess={(escalated) => handleActionSuccess(escalated)}
        />
      ) : null}
    </div>
  );
}
