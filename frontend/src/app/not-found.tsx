import type { Metadata } from "next";

import { t } from "@/i18n";
import { SiteFooter } from "@/modules/be/frame/SiteFooter";
import { SiteHeader } from "@/modules/be/frame/SiteHeader";
import { routes } from "@/lib/routes";
import { ButtonLink, Container, EmptyState } from "@/ui";

// „Няма такава страница“ (404) — със същата горна и долна лента като сайта.

export const metadata: Metadata = {
  title: t("states.notFound"),
};

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="flex-1">
        <Container className="py-10">
          <h1 className="sr-only">{t("states.notFound")}</h1>
          <EmptyState
            title={t("states.notFound")}
            action={<ButtonLink href={routes.home}>{t("states.toHome")}</ButtonLink>}
          >
            {t("states.notFoundText")}
          </EmptyState>
        </Container>
      </main>
      <SiteFooter />
    </>
  );
}
