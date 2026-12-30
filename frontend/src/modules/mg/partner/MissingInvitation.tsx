import { t } from "@/i18n";
import { routes } from "@/lib/routes";
import { ButtonLink, Container, EmptyState } from "@/ui";

/** Една и съща страница за сгрешена, изтекла, оттеглена и използвана връзка. */
export function MissingInvitation() {
  return (
    <Container className="py-10">
      <h1 className="sr-only">{t("partner.missing.title")}</h1>
      <EmptyState
        title={t("partner.missing.title")}
        action={
          <div className="flex flex-wrap justify-center gap-3">
            <ButtonLink href={routes.home}>{t("partner.page.toHome")}</ButtonLink>
            <ButtonLink href={routes.myWedding} prefetch={false} variant="quiet">
              {t("partner.page.toMyWedding")}
            </ButtonLink>
          </div>
        }
      >
        {t("partner.missing.text")}
      </EmptyState>
    </Container>
  );
}
