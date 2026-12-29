import Link from "next/link";
import type { ReactNode } from "react";

import { t } from "@/i18n";
import type { FirmStatus } from "@/lib/api/firmPage";
import { routes } from "@/lib/routes";
import { Badge, DemoMark, Icon, Notice, RoseSprig } from "@/ui";

// Общите части на екраните на фирмата. Връзките им са с prefetch={false}: иначе всяка видима
// връзка тегли страницата си предварително и посетителят опира в тавана на заявките.

export function TextLink({ href, children, label }: { href: string; children: ReactNode; label?: string }) {
  return (
    <Link href={href} prefetch={false} aria-label={label} className="inline-flex min-h-11 items-center font-bold underline">
      {children}
    </Link>
  );
}

/** Заглавието на екран: връзка към „Моята фирма“, името на фирмата, h1 и увод. */
export function ScreenHead({
  eyebrow,
  title,
  lead,
  demo,
}: {
  eyebrow?: string;
  title: string;
  lead?: ReactNode;
  /** Пробният профил гледа примерна фирма — тя носи знака си. */
  demo?: boolean;
}) {
  return (
    <header className="motion-rise @container flex items-center justify-between gap-8">
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <Link href={routes.myFirm} prefetch={false} className="inline-flex min-h-11 items-center gap-1.5 self-start font-bold underline">
          <Icon name="back" className="size-[18px]" />
          {t("firmPage.back.myFirm")}
        </Link>
        {eyebrow ? (
          <p className="text-13 font-bold uppercase tracking-[0.12em] text-main [overflow-wrap:anywhere]">{eyebrow}</p>
        ) : null}
        <h1 className="text-26 sm:text-34 [overflow-wrap:anywhere]">{title}</h1>
        {demo ? (
          <div>
            <DemoMark />
          </div>
        ) : null}
        {lead ? <p className="max-w-lead text-16 text-muted">{lead}</p> : null}
      </div>
      <RoseSprig className="hidden h-auto w-52 shrink-0 @3xl:block" />
    </header>
  );
}

/** Бележките над съдържанието: „готово“ след действие и защо без потвърден имейл не се записва. */
export function ScreenNotes({ done, unverified }: { done?: string | null; unverified: boolean }) {
  return (
    <>
      {done ? <Notice tone="success">{done}</Notice> : null}
      {unverified ? <Notice tone="warning">{t("firmPage.unverified")}</Notice> : null}
    </>
  );
}

export function StatusBadge({ status }: { status: FirmStatus }) {
  return <Badge tone={status === "approved" ? "success" : "warning"}>{t(`firmHome.list.${status}`)}</Badge>;
}

/** Двойки „етикет — стойност“ за пробния профил и за човек без потвърден имейл. */
export function Facts({ rows }: { rows: ReadonlyArray<readonly [string, string]> }) {
  return (
    <dl className="flex flex-col gap-3">
      {rows.map(([label, value]) => (
        <div key={label} className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-13 font-bold text-muted">{label}</dt>
          <dd className="whitespace-pre-line text-16 [overflow-wrap:anywhere]">{value.trim() || t("firmPage.page.empty")}</dd>
        </div>
      ))}
    </dl>
  );
}
