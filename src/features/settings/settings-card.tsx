import { useId, type ReactNode } from 'react';
import { SaveIndicator } from './save-indicator';
import type { SaveState } from './use-save-status';

export interface SettingsCardProps {
  title: string;
  saveState?: SaveState;
  children: ReactNode;
}

/** White grouped card: sentence-case title, optional save status, hairline-divided rows. */
export function SettingsCard({ title, saveState, children }: SettingsCardProps) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      data-slot="settings-card"
      className="overflow-hidden rounded-card border border-line bg-surface"
    >
      <header className="flex min-h-16 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-5 py-4 sm:px-6">
        <h2 id={headingId} className="text-h2 text-ink">
          {title}
        </h2>
        {saveState ? <SaveIndicator state={saveState} /> : null}
      </header>
      <div className="divide-y divide-line border-t border-line">{children}</div>
    </section>
  );
}

/** One row inside a settings card. */
export function SettingsRow({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div data-slot="settings-row" className={`px-5 py-4 sm:px-6 ${className}`}>
      {children}
    </div>
  );
}
