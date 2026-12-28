import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Chip } from '@/components/ui/chip';
import type { AssistantDraft } from './talk-api';

const SLOT_KEYS: Record<string, string> = {
  description: 'talk.slots.description',
  taluka: 'talk.slots.taluka',
  locality: 'talk.slots.locality',
};

function slotLabel(key: string, t: (key: string) => string): string {
  const translationKey = SLOT_KEYS[key];
  if (translationKey) return t(translationKey);
  return key.replaceAll('_', ' ');
}

export function DraftPanel({ draft }: { draft: AssistantDraft }) {
  const { t } = useTranslation();
  const headingId = useId();
  const missing = [...new Set(draft.missing_required)];

  return (
    <section
      data-slot="draft-panel"
      aria-labelledby={headingId}
      className="mt-5 rounded-card border border-line bg-paper px-4 py-3.5"
    >
      <h3 id={headingId} className="text-small font-semibold text-ink">
        {t('talk.draft.title')}
      </h3>
      <p className="text-pretty-wrap mt-1.5 text-body whitespace-pre-wrap text-ink">
        {draft.description}
      </p>
      {missing.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-small text-muted">{t('talk.draft.stillNeeded')}</span>
          {missing.map((key) => (
            <Chip key={key} tone="outline" data-slot="missing-slot">
              {slotLabel(key, t)}
            </Chip>
          ))}
        </div>
      ) : (
        <p className="mt-2 text-small text-muted">{t('talk.draft.complete')}</p>
      )}
    </section>
  );
}
