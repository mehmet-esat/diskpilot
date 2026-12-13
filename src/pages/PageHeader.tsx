import type { ReactNode } from "react";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex shrink-0 items-end justify-between gap-6 px-8 pt-5 pb-5">
      <div className="min-w-0">
        <h1 className="font-display text-[26px] leading-8 font-semibold tracking-[-0.01em]">{title}</h1>
        {subtitle && <p className="mt-1 max-w-[72ch] text-sm text-ink-2">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}
