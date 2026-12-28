import Link from "next/link";
import type { ReactNode } from "react";

import { t } from "@/i18n";
import type { MeBusiness } from "@/lib/api/types";
import { DemoMark, Icon, Notice, RoseSprig } from "@/ui";

// Малките общи части на екраните на ресторанта.
//
// Всички връзки на тези екрани са с prefetch={false}: Next.js иначе зарежда предварително
// всяка видима връзка, а тук това са по две на маса — двайсет маси биха стигнали границата
// на заявките в минута (user в config/settings.py) само с едно отваряне на страницата.

/** Връзката нагоре: „← Към всички зали“. */
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} prefetch={false} className="inline-flex min-h-11 items-center gap-1.5 self-start font-bold underline">
      <Icon name="back" className="size-[18px]" />
      <span className="[overflow-wrap:anywhere]">{children}</span>
    </Link>
  );
}

/** Заглавието на екран: връзка нагоре, надзаглавие, h1 и по желание увод и действия; клонка вдясно, когато има място — както в PageHeader. */
export function ScreenHead({
  back,
  backLabel,
  eyebrow,
  title,
  demo,
  lead,
  actions,
}: {
  back: string;
  backLabel: string;
  eyebrow?: string;
  title: string;
  /** Пробният профил гледа примерна фирма — тя носи знака си. */
  demo?: boolean;
  lead?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="motion-rise @container flex items-center justify-between gap-8">
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <BackLink href={back}>{backLabel}</BackLink>
        {eyebrow ? (
          <p className="text-13 font-bold uppercase tracking-[0.12em] text-main [overflow-wrap:anywhere]">{eyebrow}</p>
        ) : null}
        <h1 className="text-26 sm:text-34 [overflow-wrap:anywhere]">{title}</h1>
        {demo ? (
          <div>
            <DemoMark />
          </div>
        ) : null}
        {lead ? <div className="max-w-lead text-16 text-muted [overflow-wrap:anywhere]">{lead}</div> : null}
        {actions ? <div className="flex flex-wrap gap-3 pt-1">{actions}</div> : null}
      </div>
      <RoseSprig className="hidden h-auto w-52 shrink-0 @3xl:block" />
    </header>
  );
}

/**
 * Виждат ли двойките менютата на страницата на ресторанта — и ако още не, защо: фирма,
 * която не се показва на двойките, няма публична страница.
 */
export function MenusOnPage({ firm }: { firm: MeBusiness }) {
  const note =
    firm.status !== "approved"
      ? "res.menus.notApproved"
      : firm.is_listed === false
        ? "res.search.notListed"
        : "res.menus.onPage";
  return <p className="mt-2 font-semibold text-ink">{t(note)}</p>;
}

/** Бележките над съдържанието: „готово“ след действие и защо без потвърден имейл не се записва. */
export function ScreenNotes({ done, unverified }: { done: string | null; unverified: boolean }) {
  return (
    <>
      {done ? <Notice tone="success">{done}</Notice> : null}
      {unverified ? <Notice tone="warning">{t("res.unverified")}</Notice> : null}
    </>
  );
}
