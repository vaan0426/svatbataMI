import { t } from "@/i18n";
import { newFirmPath, routes } from "@/lib/routes";
import { requireUser } from "@/lib/session";
import { ButtonLink, ComingSoon, DemoNotice, EmptyState, Notice, PageHeader } from "@/ui";

import { readDone, DONE, type Query } from "../firmPage/steps";

import { FirmCard } from "./FirmCard";
import { FirmOffer } from "./FirmOffer";

// „Моята фирма“ (модул BE) — първата страница на профила за фирма: фирмите от
// GET /api/auth/me/ със състоянието им, връзките към екраните им и вписването на нова фирма
// (само с потвърден имейл; пробният профил не вписва). Снимките още предстоят.

export async function MyFirmScreen({ query = {} }: { query?: Query } = {}) {
  const session = await requireUser(routes.myFirm);

  if (session.kind === "personal") {
    return (
      <>
        <PageHeader title={t("nav.pages.myFirm")} />
        <Notice
          title={t("firmHome.personal.title")}
          action={
            <ButtonLink href={routes.myWedding} variant="quiet">
              {t("firmHome.personal.link")}
            </ButtonLink>
          }
        >
          {t("firmHome.personal.text")}
        </Notice>
      </>
    );
  }

  const firms = session.businesses;
  const verified = session.isDemo || Boolean(session.user.email_verified);
  const create = (text: "firmPage.list.create" | "firmPage.list.createMore", variant: "primary" | "quiet") =>
    session.isDemo ? null : verified ? (
      <ButtonLink href={newFirmPath} prefetch={false} variant={variant} size="lg">
        {t(text)}
      </ButtonLink>
    ) : (
      <p className="text-14 text-muted">{t("firmPage.list.unverified")}</p>
    );
  const done = readDone(query, [DONE.draftDeleted]);
  return (
    <div className="flex flex-col gap-8 pb-8">
      {session.isDemo ? <DemoNotice /> : null}
      <PageHeader title={t("nav.pages.myFirm")} lead={t("firmHome.lead")} className="pb-0 sm:pb-0" />
      {done ? <Notice tone="success">{done}</Notice> : null}

      {firms.length > 0 ? (
        <section aria-labelledby="firms-title" className="flex flex-col gap-4">
          <h2 id="firms-title" className="text-26">
            {t("firmHome.list.title")}
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            {firms.map((firm) => (
              <FirmCard key={firm.id} firm={firm} />
            ))}
          </div>
          <div>{create("firmPage.list.createMore", "quiet")}</div>
          <ComingSoon module="BE" sign="photos" title={t("firmHome.editSoon.title")} headingLevel={3}>
            {t("firmHome.editSoon.text")}
          </ComingSoon>
        </section>
      ) : (
        <EmptyState title={t("firmHome.none.title")} action={create("firmPage.list.create", "primary")}>
          {t("firmHome.none.text")}
        </EmptyState>
      )}

      <FirmOffer />
    </div>
  );
}
