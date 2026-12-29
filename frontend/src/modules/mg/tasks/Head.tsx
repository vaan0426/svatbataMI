import Link from "next/link";
import type { ReactNode } from "react";

import { t } from "@/i18n";
import { routes } from "@/lib/routes";
import { Icon } from "@/ui";

// Горната част на екраните със задачите: връзка назад, име на сватбата и заглавие.

export function Head({ back, backLabel, eyebrow, title, children }: {
  back: string;
  backLabel: string;
  eyebrow?: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <header className="motion-rise flex min-w-0 flex-col gap-2">
      <Link href={back} prefetch={false} className="inline-flex min-h-11 items-center gap-1.5 self-start font-bold underline">
        <Icon name="back" className="size-[18px]" />
        {backLabel}
      </Link>
      {eyebrow ? (
        <p className="text-13 font-bold uppercase tracking-[0.12em] text-main [overflow-wrap:anywhere]">{eyebrow}</p>
      ) : null}
      <h1 className="text-26 sm:text-34">{title}</h1>
      {children}
    </header>
  );
}

export function ScreenHead({ eyebrow, children }: { eyebrow?: string; children?: ReactNode }) {
  return (
    <Head back={routes.myWedding} backLabel={t("tasks.back")} eyebrow={eyebrow} title={t("nav.pages.tasks")}>
      {children}
    </Head>
  );
}
