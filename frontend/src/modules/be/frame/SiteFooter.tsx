import Link from "next/link";

import { t } from "@/i18n";
import { routes } from "@/lib/routes";
import { Container, MakerSign, RoseSprig } from "@/ui";

import { MotionSwitch } from "./MotionSwitch";

/** Долната лента: марката (знакът пред името), нарисувана клонка (само на широк екран) и връзките към условията и поверителността. */
export function SiteFooter() {
  const links = [
    { href: routes.forFirms, label: t("nav.forFirms") },
    { href: routes.terms, label: t("nav.terms") },
    { href: routes.privacy, label: t("nav.privacy") },
  ];
  return (
    <footer className="mt-auto text-14 text-muted-strong">
      <Container className="flex flex-col items-center gap-2 pb-7 pt-5 md:flex-row md:flex-wrap md:justify-between md:gap-x-6">
        <p className="flex flex-wrap items-center justify-center gap-x-2.5">
          <MakerSign className="size-9" />
          <span className="font-display text-21 font-bold text-brand">{t("brand.name")}</span>
          <span>{t("brand.project")}</span>
        </p>
        <RoseSprig className="hidden h-auto w-[200px] lg:block" />
        <nav aria-label={t("nav.footer")}>
          <ul className="flex flex-wrap justify-center gap-x-2">
            {links.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="inline-flex min-h-11 items-center px-2 font-semibold no-underline hover:underline">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <MotionSwitch />
      </Container>
    </footer>
  );
}
