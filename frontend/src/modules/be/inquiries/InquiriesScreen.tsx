import { t } from "@/i18n";
import { routes } from "@/lib/routes";
import { requireUser } from "@/lib/session";
import { ButtonLink, ComingSoon, Notice, PageHeader } from "@/ui";

import { inquiryGate } from "./access";
import { GateNote } from "./GateNote";

// „Запитвания“ (/moyata-svatba/zapitvania). Списъкът с разговорите и офертите още предстои;
// дотогава тук идва човек след изпратено запитване и вижда, че е тръгнало.

export async function InquiriesScreen({ sent }: { sent: boolean }) {
  const session = await requireUser();
  const gate = inquiryGate(session);
  const head = <PageHeader title={t("nav.pages.inquiries")} />;
  if (gate.status === "business" || gate.status === "helper") {
    return (
      <>
        {head}
        <GateNote status={gate.status} />
      </>
    );
  }
  return (
    <div className="flex flex-col gap-4 pb-8">
      {head}
      {sent ? <Notice tone="success">{t("inquiries.list.sent")}</Notice> : null}
      <ComingSoon module="BE" sign="inquiry" title={t("inquiries.list.soonTitle")}>
        {t("inquiries.list.soonText")}
      </ComingSoon>
      <div>
        <ButtonLink href={routes.search} variant="quiet">
          {t("inquiries.list.search")}
        </ButtonLink>
      </div>
    </div>
  );
}
