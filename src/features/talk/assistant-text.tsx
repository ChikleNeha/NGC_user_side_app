import { FileText } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { ComplaintDetail } from '@/features/complaints/complaints-api';
import { formatDate, isLanguage } from '@/lib/i18n';

const REFERENCE_PATTERN = /\bGRV-[A-Za-z0-9]{3,}\b/g;

export type ComplaintLookup = (publicId: string) => ComplaintDetail | null;

interface AssistantTextProps {
  text: string;
  lookupComplaint: ComplaintLookup;
}

/**
 * Assistant text with every GRV reference replaced by a small complaint chip. When the
 * complaint is in the query cache the chip names its category and filing date; otherwise it
 * reads "your complaint". The raw reference is never rendered.
 */
export function AssistantText({ text, lookupComplaint }: AssistantTextProps) {
  const { t, i18n } = useTranslation();
  const language = isLanguage(i18n.language) ? i18n.language : 'en';
  const pieces: ReactNode[] = [];
  let cursor = 0;

  for (const match of text.matchAll(REFERENCE_PATTERN)) {
    const index = match.index ?? 0;
    if (index > cursor) pieces.push(text.slice(cursor, index));

    const publicId = match[0];
    const complaint = lookupComplaint(publicId);
    let label = t('talk.yourComplaint');
    if (complaint && complaint.category_label) {
      const date = complaint.filed_at ? formatDate(complaint.filed_at, language) : '';
      label = date
        ? t('talk.complaintChip', { category: complaint.category_label, date })
        : complaint.category_label;
    }
    pieces.push(
      <span key={`${publicId}-${index}`} data-slot="complaint-chip" className="complaint-chip">
        <FileText aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.75} />
        <span>{label}</span>
      </span>,
    );
    cursor = index + publicId.length;
  }

  if (cursor < text.length) pieces.push(text.slice(cursor));
  return <>{pieces}</>;
}
