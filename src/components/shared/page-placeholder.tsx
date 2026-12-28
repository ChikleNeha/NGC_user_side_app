import type * as React from 'react';

export interface PagePlaceholderProps {
  title: string;
  body: string;
  children?: React.ReactNode;
}

/** Standard frame for Phase 1 placeholder pages. Each route fills this with its own copy later. */
export function PagePlaceholder({ title, body, children }: PagePlaceholderProps) {
  return (
    <section className="mx-auto w-full max-w-3xl px-4 pt-10 pb-12 sm:px-6 md:pt-16">
      <h1 className="text-h1 text-balance text-ink">{title}</h1>
      <p className="text-pretty-wrap mt-4 max-w-[36rem] text-lead text-muted">{body}</p>
      {children}
    </section>
  );
}
