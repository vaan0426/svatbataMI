import { t } from "@/i18n";
import type { MeBusiness } from "@/lib/api/types";
import { firmBusyDatesHref, firmPackagesHref, firmPageHref, firmStepsHref } from "@/lib/routes";

import { TextLink } from "./parts";

// Връзките на картата на фирмата към екраните, с които тя държи сама страницата си — за всеки
// вид фирма. „Първи стъпки“ стои, докато страницата не е одобрена.

export function FirmPageLinks({ firm }: { firm: MeBusiness }) {
  const links = [
    ...(firm.status === "approved"
      ? []
      : [{ key: "steps", href: firmStepsHref(firm.id), text: t("firmPage.pages.steps"), label: "stepsName" as const }]),
    { key: "page", href: firmPageHref(firm.id), text: t("firmPage.pages.page"), label: "pageName" as const },
    { key: "packages", href: firmPackagesHref(firm.id), text: t("firmPage.pages.packages"), label: "packagesName" as const },
    { key: "busy", href: firmBusyDatesHref(firm.id), text: t("firmPage.pages.busy"), label: "busyName" as const },
  ];
  return (
    <ul
      aria-label={t("firmPage.card.label", { name: firm.name })}
      className="flex flex-wrap gap-x-6 border-t border-line pt-1"
    >
      {links.map((link) => (
        <li key={link.key}>
          <TextLink href={link.href} label={t(`firmPage.card.${link.label}`, { name: firm.name })}>
            {link.text}
          </TextLink>
        </li>
      ))}
    </ul>
  );
}
