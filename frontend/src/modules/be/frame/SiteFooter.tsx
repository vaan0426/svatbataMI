import Link from "next/link";

import { t } from "@/i18n";
import { routes } from "@/lib/routes";
import { Container } from "@/ui";

/** Долната лента: марката и връзките към условията и поверителността. */
export function SiteFooter() {
  const links = [
    { href: routes.forFirms, label: t("nav.forFirms") },
    { href: routes.terms, label: t("nav.terms") },
    { href: routes.privacy, label: t("nav.privacy") },
  ];
  return (
    <footer data-surface="dark" className="mt-auto bg-night text-14 text-on-dark">
      <Container className="flex flex-col gap-3 py-6 sm:flex-row sm:items-center sm:justify-between">
        <p>
          {t("brand.name")} · {t("brand.project")}
        </p>
        <nav aria-label={t("nav.footer")}>
          <ul className="flex flex-wrap gap-x-2">
            {links.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="inline-flex min-h-11 items-center px-2 text-on-dark underline hover:text-white">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </Container>
    </footer>
  );
}
