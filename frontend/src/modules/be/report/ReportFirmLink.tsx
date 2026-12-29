import { t } from "@/i18n";
import { firmReportHref } from "@/lib/routes";
import { buttonClasses } from "@/ui";

import { CarryingLink } from "../inquiries/CarriedLinks";

/** Тихият бутон на страницата на фирма: изборът, задачата и търсенето пътуват с него. */
export function ReportFirmLink({ firm }: { firm: number }) {
  return (
    <CarryingLink href={firmReportHref(firm)} back="keep" className={buttonClasses("quiet", "md", false, "self-start")}>
      {t("report.link")}
    </CarryingLink>
  );
}
