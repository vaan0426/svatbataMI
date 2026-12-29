import Link from "next/link";

import { t } from "@/i18n";
import { getSiteStatus } from "@/lib/api";
import { registerHref, routes } from "@/lib/routes";
import { getSessionState } from "@/lib/session";
import { ButtonLink, Card, ComingSoon, Container, Notice, PageHeader } from "@/ui";

import { PlanCard } from "../home/PlanCard";
import { firmPlan } from "../home/plans";

// „За фирми“ (/za-firmi): какво е безплатно и какво ще е платено за фирма и какво може да
// направи сега: сама вписва и попълва страницата си, отговаря на запитвания, праща оферти и следи
// сделките си, а ресторантът въвежда и залите, менютата и условията си. Казваме направо кое има и
// кое предстои (без срокове, без обещание, че някой ще пише на фирмата, и без измислен адрес за връзка).
// Докато сайтът не праща писма, регистрацията не може да се довърши — казва се тук, преди формата.
// „Регистрация за фирма“, „Вход“ и стъпките за регистрация („Какво можете да направите сега“) са
// за посетител: влязлата фирма има една връзка към „Моята фирма“, а личният профил — изречение, че
// страницата е за фирми. Плановете и „Предстои“ виждат всички. Когато сървърът не каже кой е
// влязъл, страницата е както за посетител.

export async function ForFirmsScreen() {
  const [{ mail }, state] = await Promise.all([getSiteStatus(), getSessionState()]);
  const viewer = state.status === "signed-in" ? state.session.kind : "visitor";
  const plan = firmPlan();
  const steps = [
    { id: "register", title: t("forFirms.join.register.title"), text: t("forFirms.join.register.text") },
    { id: "verify", title: t("forFirms.join.verify.title"), text: t(mail ? "forFirms.join.verify.text" : "forFirms.join.verify.textNoMail") },
    { id: "firm", title: t("forFirms.join.firm.title"), text: t("forFirms.join.firm.text") },
  ];
  return (
    <Container className="flex flex-col gap-10 pb-12">
      <PageHeader
        title={t("nav.pages.forFirms")}
        lead={t("forFirms.lead")}
        actions={
          viewer === "visitor" ? (
            <ButtonLink href={registerHref({ kind: "business" })} size="lg">
              {t("forFirms.cta.register")}
            </ButtonLink>
          ) : viewer === "business" ? (
            <ButtonLink href={routes.myFirm} prefetch={false} size="lg">
              {t("forFirms.signedIn.toMyFirm")}
            </ButtonLink>
          ) : undefined
        }
      />
      {viewer === "personal" ? <Notice>{t("forFirms.signedIn.personal")}</Notice> : null}

      <section aria-labelledby="firm-plans" className="flex flex-col gap-4">
        <h2 id="firm-plans" className="text-26 sm:text-34">
          {t("forFirms.plans.title")}
        </h2>
        <div className="lg:max-w-[760px]">
          <PlanCard title={t("home.plans.firms.title")} free={plan.free} paid={plan.paid} />
        </div>
      </section>

      {viewer === "visitor" ? (
        <section aria-labelledby="firm-join" className="flex flex-col gap-4">
          <h2 id="firm-join" className="text-26 sm:text-34">
            {t("forFirms.join.title")}
          </h2>
          {mail ? null : <Notice tone="warning">{t("auth.mailOff.register")}</Notice>}
          <Notice>{t("forFirms.join.now")}</Notice>
          <ol className="grid gap-4 md:grid-cols-3">
            {steps.map((step, index) => (
              <li key={step.id}>
                <Card className="h-full">
                  <span aria-hidden="true" className="font-display text-21 italic text-main">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <h3 className="font-sans text-18 font-bold">{step.title}</h3>
                  <p className="text-14 text-muted">{step.text}</p>
                </Card>
              </li>
            ))}
          </ol>
          <Soon headingLevel={3} />
        </section>
      ) : (
        <Soon headingLevel={2} />
      )}

      {viewer === "visitor" ? <JoinCard mail={mail} /> : null}
    </Container>
  );
}

/** Какво още предстои за фирмите — за всеки, който отвори страницата. */
function Soon({ headingLevel }: { headingLevel: 2 | 3 }) {
  return (
    <ComingSoon module="BE" sign="photos" title={t("forFirms.join.soon.title")} headingLevel={headingLevel}>
      {t("forFirms.join.soon.text")}
    </ComingSoon>
  );
}

/** Поканата за посетител: регистрация за фирма или вход. */
function JoinCard({ mail }: { mail: boolean }) {
  return (
    <Card tone="tint" className="items-start gap-4">
      <h2 className="text-26">{t("forFirms.cta.title")}</h2>
      <p className="max-w-lead text-16 text-muted">{t(mail ? "forFirms.cta.text" : "forFirms.cta.textNoMail")}</p>
      <div className="flex flex-wrap items-center gap-3">
        <ButtonLink href={registerHref({ kind: "business" })} size="lg">
          {t("forFirms.cta.register")}
        </ButtonLink>
        <span className="text-14 text-muted">
          {t("forFirms.cta.haveAccount")}{" "}
          <Link href={routes.signIn} className="inline-flex min-h-11 items-center font-bold underline">
            {t("forFirms.cta.signIn")}
          </Link>
        </span>
      </div>
    </Card>
  );
}
