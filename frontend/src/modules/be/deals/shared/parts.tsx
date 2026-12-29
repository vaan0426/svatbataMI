import Link from "next/link";
import type { ReactNode } from "react";

import { t } from "@/i18n";
import type { DealStage } from "@/lib/api/deals";
import { Badge, Icon } from "@/ui";

// Малките общи части на екраните на сделките. Връзките им са с prefetch={false}: иначе всяка
// видима връзка тегли страницата си предварително и посетителят опира в тавана на заявките.

export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} prefetch={false} className="inline-flex min-h-11 items-center gap-1.5 self-start font-bold underline">
      <Icon name="back" className="size-[18px]" />
      <span className="[overflow-wrap:anywhere]">{children}</span>
    </Link>
  );
}

/** Заглавието на екран: връзка нагоре, надзаглавие, h1 и каквото стои под него. */
export function DealHead({
  back,
  backLabel,
  eyebrow,
  title,
  children,
}: {
  back: string;
  backLabel: string;
  eyebrow?: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <header className="motion-rise flex flex-col gap-2 pt-4 sm:pt-6">
      <BackLink href={back}>{backLabel}</BackLink>
      {eyebrow ? <p className="text-13 font-bold uppercase tracking-[0.12em] text-main">{eyebrow}</p> : null}
      <h1 className="text-26 sm:text-34 [overflow-wrap:anywhere]">{title}</h1>
      {children}
    </header>
  );
}

export function StageBadge({ stage }: { stage: DealStage }) {
  return <Badge tone={stage === "cancelled" ? "error" : "success"}>{t(`deals.stage.${stage}`)}</Badge>;
}

/** Тихият знак на скрита сделка — вижда го само този, чийто е списъкът. */
export function HiddenMark() {
  return (
    <p className="flex items-start gap-2 text-14 font-semibold text-muted">
      <Icon name="lock" className="mt-0.5 size-[18px]" />
      <span>{t("deals.hidden")}</span>
    </p>
  );
}

/** Двойки „етикет — стойност“. Дългите стойности се пренасят и не разпъват екрана. */
export function Facts({ rows, className = "" }: { rows: ReadonlyArray<readonly [string, ReactNode]>; className?: string }) {
  return (
    <dl className={`grid gap-x-6 gap-y-3 ${className}`}>
      {rows.map(([label, value]) => (
        <div key={label} className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-13 font-bold text-muted">{label}</dt>
          <dd className="text-16 font-bold [overflow-wrap:anywhere]">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
