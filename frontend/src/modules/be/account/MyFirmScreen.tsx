import { t } from "@/i18n";
import { routes } from "@/lib/routes";
import { requireUser } from "@/lib/session";
import { ButtonLink, ComingSoon, DemoNotice, EmptyState, Notice, PageHeader } from "@/ui";

import { FirmCard } from "./FirmCard";
import { FirmOffer } from "./FirmOffer";

// „Моята фирма“ (модул BE) — първата страница на профила за фирма: фирмите от
// GET /api/auth/me/ със състоянието им. Самостоятелно вписване и промени още няма (предстои).

export async function MyFirmScreen() {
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
  return (
    <div className="flex flex-col gap-8 pb-8">
      {session.isDemo ? <DemoNotice /> : null}
      <PageHeader title={t("nav.pages.myFirm")} lead={t("firmHome.lead")} className="pb-0 sm:pb-0" />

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
          <ComingSoon module="BE" sign="page" title={t("firmHome.editSoon.title")} headingLevel={3}>
            {t(firms.some((firm) => firm.category === "venue") ? "firmHome.editSoon.venueText" : "firmHome.editSoon.text")}
          </ComingSoon>
        </section>
      ) : (
        <EmptyState title={t("firmHome.none.title")}>{t("firmHome.none.text")}</EmptyState>
      )}

      <FirmOffer />
    </div>
  );
}
