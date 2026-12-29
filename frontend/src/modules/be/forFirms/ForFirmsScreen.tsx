import Link from "next/link";

import { t } from "@/i18n";
import { registerHref, routes } from "@/lib/routes";
import { ButtonLink, Card, ComingSoon, Container, Notice, PageHeader } from "@/ui";

import { PlanCard } from "../home/PlanCard";
import { firmPlan } from "../home/plans";

// „За фирми“ (/za-firmi): какво е безплатно и какво ще е платено за фирма и какво може да
// направи сега. Сама фирмата още не се вписва; вписаната отговаря на запитвания, праща оферти и
// следи сделките си, а ресторантът въвежда и залите, менютата и условията си — казваме направо кое има и кое предстои (без срокове, без обещание, че някой
// ще пише на фирмата, и без измислен адрес за връзка).

export function ForFirmsScreen() {
  const plan = firmPlan();
  const steps = [
    { id: "register", title: t("forFirms.join.register.title"), text: t("forFirms.join.register.text") },
    { id: "verify", title: t("forFirms.join.verify.title"), text: t("forFirms.join.verify.text") },
  ];
  return (
    <Container className="flex flex-col gap-10 pb-12">
      <PageHeader
        title={t("nav.pages.forFirms")}
        lead={t("forFirms.lead")}
        actions={
          <ButtonLink href={registerHref({ kind: "business" })} size="lg">
            {t("forFirms.cta.register")}
          </ButtonLink>
        }
      />

      <section aria-labelledby="firm-plans" className="flex flex-col gap-4">
        <h2 id="firm-plans" className="text-26 sm:text-34">
          {t("forFirms.plans.title")}
        </h2>
        <div className="lg:max-w-[760px]">
          <PlanCard title={t("home.plans.firms.title")} free={plan.free} paid={plan.paid} />
        </div>
      </section>

      <section aria-labelledby="firm-join" className="flex flex-col gap-4">
        <h2 id="firm-join" className="text-26 sm:text-34">
          {t("forFirms.join.title")}
        </h2>
        <Notice tone="warning">{t("forFirms.join.notOpen")}</Notice>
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
          <li>
            <ComingSoon module="BE" sign="page" title={t("forFirms.join.page.title")} headingLevel={3} className="h-full">
              {t("forFirms.join.page.text")}
            </ComingSoon>
          </li>
        </ol>
      </section>

      <Card tone="tint" className="items-start gap-4">
        <h2 className="text-26">{t("forFirms.cta.title")}</h2>
        <p className="max-w-lead text-16 text-muted">{t("forFirms.cta.text")}</p>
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
    </Container>
  );
}
