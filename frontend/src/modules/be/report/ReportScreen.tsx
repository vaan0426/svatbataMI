import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { t } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import type { BusinessDetail } from "@/lib/api/types";
import { firmHref, firmReportHref, parseFirmId, routes, signInHref } from "@/lib/routes";
import { currentPath, getSessionState } from "@/lib/session";
import { ButtonLink, Card, Container, DemoMark, Icon, KindChip, Notice, PageHeader } from "@/ui";

import { loadFirm } from "../firm/FirmScreen";
import { CarryingLink } from "../inquiries/CarriedLinks";
import { ChoiceKeepingError } from "../inquiries/SearchChoice";

import { KIND_OPTIONS } from "./form";
import { ReportForm } from "./ReportForm";

// „Докладвайте“ (/firmi/[id]/dokladvai): сигнал за фирма до екипа. Изпраща само влязъл човек с
// потвърден имейл; всеки друг вижда защо и какво ще може да напише. Фирма, която я няма, дава
// „Няма такава страница“ (404 — решава го още Proxy, src/lib/firmGate.ts).

export async function reportMetadata(rawId: string): Promise<Metadata> {
  const id = parseFirmId(rawId);
  const result = id === null ? null : await loadFirm(id);
  const robots = { index: false, follow: false };
  if (!result || (!result.ok && result.status === 404)) return { title: t("states.notFound"), robots };
  return { title: result.ok ? t("report.metaTitle", { name: result.data.name }) : t("report.title"), robots };
}

export async function ReportScreen({ rawId }: { rawId: string }) {
  const id = parseFirmId(rawId);
  if (id === null) notFound();
  const result = await loadFirm(id);
  if (!result.ok) {
    if (result.status === 404) notFound();
    return (
      <Container className="py-8">
        <h1 className="sr-only">{t("report.title")}</h1>
        <ChoiceKeepingError retryHref={firmReportHref(id)}>{errorMessage(result)}</ChoiceKeepingError>
      </Container>
    );
  }
  return (
    <Container className="pb-12 pt-4">
      <div className="flex max-w-2xl flex-col gap-2">
        <CarryingLink
          href={firmHref(id)}
          back="keep"
          className="inline-flex min-h-11 items-center gap-1.5 self-start font-semibold text-link"
        >
          <Icon name="back" className="size-[18px]" />
          {t("report.backToFirm")}
        </CarryingLink>
        <Heading firm={result.data} />
        {await body(result.data)}
      </div>
    </Container>
  );
}

function Heading({ firm }: { firm: BusinessDetail }) {
  return (
    <PageHeader title={t("report.title")}>
      <p className="text-21 font-bold">{firm.name}</p>
      <div className="flex flex-wrap items-center gap-2">
        <KindChip kind={firm.category} />
        {firm.is_demo ? <DemoMark /> : null}
        <span className="text-14 text-muted">{firm.city.name}</span>
      </div>
      <p className="text-16 text-muted">{t("report.intro")}</p>
      {firm.is_demo ? <p className="text-14 font-semibold">{t("report.sample")}</p> : null}
    </PageHeader>
  );
}

/** Формата — или защо я няма за този, който гледа. */
async function body(firm: BusinessDetail): Promise<ReactNode> {
  const state = await getSessionState();
  if (state.status === "unavailable") {
    return <ChoiceKeepingError retryHref={firmReportHref(firm.id)}>{errorMessage(state.failure)}</ChoiceKeepingError>;
  }
  if (state.status === "signed-out") {
    // След входа човекът се връща тук — пътят носи и избора, и търсенето (дава го proxy).
    const here = (await currentPath()) ?? firmReportHref(firm.id);
    return (
      <Closed
        reason={t("report.gate.signedOut")}
        action={
          <ButtonLink href={signInHref(here)} prefetch={false}>
            {t("report.gate.signIn")}
          </ButtonLink>
        }
      />
    );
  }
  const { session } = state;
  if (session.isDemo) return <Closed reason={t("report.gate.demo")} />;
  if (!session.user.email_verified) {
    return (
      <Closed
        reason={t("report.gate.unverified")}
        action={
          <ButtonLink href={routes.profile} prefetch={false} variant="quiet">
            {t("report.gate.toProfile")}
          </ButtonLink>
        }
      />
    );
  }
  return (
    <Card>
      <ReportForm firm={firm.id} />
    </Card>
  );
}

/** Без форма: едно честно изречение и какво се изпраща оттук. */
function Closed({ reason, action }: { reason: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col gap-4">
      <Notice tone="info" action={action}>
        {reason}
      </Notice>
      <Card as="section">
        <h2 className="text-21">{t("report.about.title")}</h2>
        <ul className="flex flex-col gap-2 text-14">
          {KIND_OPTIONS.map((kind) => (
            <li key={kind}>
              <span className="font-bold">{t(`report.kinds.${kind}.label`)}</span>
              <span className="block text-muted">{t(`report.kinds.${kind}.text`)}</span>
            </li>
          ))}
        </ul>
        <p className="text-14 text-muted">{t("report.about.after")}</p>
      </Card>
    </div>
  );
}
