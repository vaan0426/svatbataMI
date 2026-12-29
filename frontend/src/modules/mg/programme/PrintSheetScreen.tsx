import Link from "next/link";
import type { ReactNode } from "react";

import { t } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { getProgrammePrint } from "@/lib/api";
import {
  PRINT_FOR_GUESTS,
  PRINT_FOR_PARAM,
  programmeGuestPrintHref,
  programmeHref,
  programmePrintHref,
} from "@/lib/routes";
import { chipClasses, EmptyState, ErrorState, Icon, Notice } from "@/ui";

import { requireProgramme } from "./access";
import { PrintButton } from "./PrintButton";
import { PrintSheet } from "./PrintSheet";
import type { Query } from "./steps";

// „Лист за печат“ на програмата (модул MG): две версии по адреса — за двойката и за гостите.
// Само чете, затова го отварят и помощниците, и пробният профил. Всичко около листа е
// print:hidden — на хартия остава само той.

/** На хартия: черно върху бяло и без разтегнатата подредба на body. */
const PAPER =
  "print:max-w-none print:gap-0 print:p-0 print:**:text-black print:[body:has(&)]:block print:[body:has(&)]:min-h-0 print:[body:has(&)]:bg-surface";

function Page({ children }: { children: ReactNode }) {
  return (
    <main id="main" className={`mx-auto flex w-full max-w-prose flex-col gap-4 px-4 py-4 sm:py-8 ${PAPER}`}>
      <div className="print:hidden">
        <Link href={programmeHref} prefetch={false} className="inline-flex min-h-11 items-center gap-1.5 font-bold underline">
          <Icon name="back" className="size-[18px]" />
          <span>{t("nav.pages.programme")}</span>
        </Link>
      </div>
      {children}
    </main>
  );
}

function Versions({ guests }: { guests: boolean }) {
  const items = [
    { href: programmePrintHref, label: t("programme.sheet.ours"), current: !guests },
    { href: programmeGuestPrintHref, label: t("programme.sheet.guests"), current: guests },
  ];
  return (
    <nav aria-label={t("programme.sheet.versions")}>
      <ul className="flex flex-wrap gap-2">
        {items.map((item) => (
          <li key={item.href}>
            <Link href={item.href} prefetch={false} aria-current={item.current ? "page" : undefined} className={chipClasses(item.current)}>
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export async function PrintSheetScreen({ query }: { query: Query }) {
  const raw = query[PRINT_FOR_PARAM];
  const guests = (Array.isArray(raw) ? raw[0] : raw) === PRINT_FOR_GUESTS;
  const here = guests ? programmeGuestPrintHref : programmePrintHref;
  const failed = (message: string) => (
    <Page>
      <h1 className="text-26">{t("nav.pages.programmePrint")}</h1>
      <ErrorState retryHref={here}>{message}</ErrorState>
    </Page>
  );
  const access = await requireProgramme(here);
  if (!access.ok) return failed(errorMessage(access.failure));

  const { token, wedding, couple, canWrite, session } = access;
  const result = await getProgrammePrint(token, wedding.id, guests ? "guests" : "couple");
  if (!result.ok) return failed(errorMessage(result));
  const sheet = result.data;
  const empty = sheet.events.length === 0;
  const note = guests ? "guestsNote" : couple && !session.isDemo ? "oursNote" : "lookingNote";

  return (
    <Page>
      <div className="flex flex-col gap-3 print:hidden">
        {session.isDemo ? <Notice tone="warning">{t("states.demoProfile")}</Notice> : null}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Versions guests={guests} />
          {empty ? null : <PrintButton />}
        </div>
        {empty ? null : <p className="text-14 text-muted">{t(`programme.sheet.${note}`)}</p>}
      </div>

      {empty ? (
        <>
          <h1 className="text-26 [overflow-wrap:anywhere]">{sheet.title}</h1>
          <EmptyState
            title={t(guests ? "programme.sheet.guestsEmptyTitle" : "programme.sheet.emptyTitle")}
            action={
              <Link href={programmeHref} prefetch={false} className="inline-flex min-h-11 items-center font-bold underline">
                {t("programme.tile.action")}
              </Link>
            }
          >
            {guests
              ? t(canWrite ? "programme.sheet.guestsEmpty" : "programme.sheet.guestsEmptyReadOnly")
              : t(canWrite ? "programme.sheet.empty" : "programme.sheet.emptyReadOnly")}
          </EmptyState>
        </>
      ) : (
        <PrintSheet sheet={sheet} />
      )}
    </Page>
  );
}
