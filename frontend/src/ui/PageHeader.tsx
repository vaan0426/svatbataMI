import type { ReactNode } from "react";

import { cx } from "./cx";
import { RoseSprig } from "./Roses";

/** Заглавието на страница: един h1, по желание надзаглавие, кратък увод и действия; клонка вдясно, когато има място. */
export function PageHeader({
  title,
  eyebrow,
  lead,
  actions,
  className,
  children,
}: {
  title: ReactNode;
  eyebrow?: ReactNode;
  lead?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <header className={cx("motion-rise @container flex items-center justify-between gap-8 py-6 sm:py-8", className)}>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        {eyebrow ? <p className="text-13 font-bold uppercase tracking-[0.12em] text-rose">{eyebrow}</p> : null}
        <h1 className="text-26 sm:text-34">{title}</h1>
        {lead ? <p className="max-w-lead text-18 text-muted">{lead}</p> : null}
        {children}
        {actions ? <div className="flex flex-wrap gap-3 pt-1">{actions}</div> : null}
      </div>
      <RoseSprig className="hidden h-auto w-52 shrink-0 @3xl:block" />
    </header>
  );
}
