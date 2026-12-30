import type { Metadata } from "next";
import { headers } from "next/headers";

import { t } from "@/i18n";
import { SiteFooter } from "@/modules/be/frame/SiteFooter";
import { SiteHeader } from "@/modules/be/frame/SiteHeader";
import { isInvitationPath, routes } from "@/lib/routes";
import { PATH_HEADER } from "@/lib/session/headers";
import { MissingInvitation } from "@/modules/mg/partner/MissingInvitation";
import { ButtonLink, Container, EmptyState } from "@/ui";

// „Няма такава страница“ (404) — със същата горна и долна лента като сайта.

export const metadata: Metadata = {
  title: t("states.notFound"),
};

// Негодна връзка от покана (proxy.ts я праща тук с 404) получава своите думи: целият текст е в HTML-а.
export default async function NotFound() {
  const invitation = isInvitationPath((await headers()).get(PATH_HEADER) ?? "");
  return (
    <>
      <SiteHeader />
      <main id="main" className="flex-1">
        {invitation ? (
          <MissingInvitation />
        ) : (
          <Container className="py-10">
            <h1 className="sr-only">{t("states.notFound")}</h1>
            <EmptyState
              title={t("states.notFound")}
              action={<ButtonLink href={routes.home}>{t("states.toHome")}</ButtonLink>}
            >
              {t("states.notFoundText")}
            </EmptyState>
          </Container>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
