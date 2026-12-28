import { t } from "@/i18n";
import { routes } from "@/lib/routes";
import { ButtonLink, Container, Notice, PageHeader } from "@/ui";

// „Условия за ползване“ и „Поверителност“: честна заготовка. Истинският текст се
// подготвя с адвокат и се публикува, преди сайтът да отвори за истинско ползване.
// Тук не се пише нито ред измислен правен текст.

export function LegalPlaceholder({ title, preparing }: { title: string; preparing: string }) {
  return (
    <Container className="flex flex-col gap-6 pb-12">
      <PageHeader title={title} />
      <div className="flex max-w-prose flex-col gap-4">
        <Notice tone="info" title={preparing}>
          {t("legal.beforeOpening")}
        </Notice>
        <p className="text-16 text-muted">{t("legal.trial")}</p>
        <ButtonLink href={routes.home} variant="quiet" className="self-start">
          {t("states.toHome")}
        </ButtonLink>
      </div>
    </Container>
  );
}
