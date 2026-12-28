import Link from "next/link";
import type { ReactNode } from "react";

import { t, tn } from "@/i18n";
import type { City } from "@/lib/api/types";
import type { Category } from "@/lib/categories";
import { routes, searchHref } from "@/lib/routes";
import { ButtonLink, Card, Container, ErrorState, ModuleSign } from "@/ui";

import { PlanCard } from "./PlanCard";
import { couplePlan, firmPlan } from "./plans";

// Разделите на началната страница под търсачката. Без връзка със сървъра:
// данните (видове, градове) идват отвън, за да се проверяват с проби.

/** Раздел с h2 и кратък увод. */
export function HomeSection({
  id,
  title,
  lead,
  children,
  className,
}: {
  id: string;
  title: string;
  lead?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section aria-labelledby={id} className={className}>
      <Container className="flex flex-col gap-5 py-10 sm:py-12">
        <div className="flex flex-col gap-2">
          <h2 id={id} className="text-26 sm:text-34">
            {title}
          </h2>
          {lead ? <p className="max-w-lead text-16 text-muted">{lead}</p> : null}
        </div>
        {children}
      </Container>
    </section>
  );
}

/** Видовете фирми като карти: знакът (икона и цвят) на модула и името; водят към търсенето. */
export function KindCards({ kinds }: { kinds: readonly Category[] }) {
  return (
    <ul className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
      {kinds.map((kind) => (
        <li key={kind.key}>
          <Link
            href={searchHref({ category: kind.key })}
            className="flex min-h-11 items-center gap-3 rounded-card border border-line bg-surface p-4 font-bold text-ink no-underline hover:border-main hover:text-main"
          >
            <ModuleSign code={kind.module} size="md" />
            <span>{kind.label}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Градовете с броя одобрени фирми. Град без фирми го казва направо и не е връзка. */
export function CityList({ cities }: { cities: readonly City[] | null }) {
  if (cities === null) return <ErrorState retryHref={routes.home} />;
  const allEmpty = cities.every((city) => city.business_count === 0);
  return (
    <div className="flex flex-col gap-4">
      {allEmpty ? <p className="max-w-lead text-16 text-muted">{t("home.cities.allEmpty")}</p> : null}
      <ul className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-3">
        {cities.map((city) => {
          const count = city.business_count > 0 ? tn("common.count.firms", city.business_count) : t("home.cities.none");
          const inner = (
            <>
              <span className="font-bold">{city.name}</span>
              <span className="text-14 text-muted">{count}</span>
            </>
          );
          const box = "flex min-h-11 items-center justify-between gap-3 rounded-control px-4 py-3";
          return (
            <li key={city.slug}>
              {city.business_count > 0 ? (
                <Link
                  href={searchHref({ city: city.slug })}
                  className={`${box} border border-line bg-surface text-ink no-underline hover:border-main`}
                >
                  {inner}
                </Link>
              ) : (
                <div className={`${box} border border-line bg-tint text-ink`}>{inner}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Как работи — три стъпки. */
export function HowItWorks() {
  const steps = [
    { id: "search", title: t("home.steps.search.title"), text: t("home.steps.search.text") },
    { id: "look", title: t("home.steps.look.title"), text: t("home.steps.look.text") },
    { id: "plan", title: t("home.steps.plan.title"), text: t("home.steps.plan.text") },
  ];
  return (
    <ol className="grid gap-4 md:grid-cols-3">
      {steps.map((step, index) => (
        <li key={step.id}>
          <Card className="h-full">
            <span aria-hidden="true" className="font-display text-21 italic text-main">
              {String(index + 1).padStart(2, "0")}
            </span>
            <h3 className="text-21">{step.title}</h3>
            <p className="text-14 text-muted">{step.text}</p>
          </Card>
        </li>
      ))}
    </ol>
  );
}

/** Безплатно и платено — за двойките и за фирмите, без цени. */
export function HomePlans() {
  const couples = couplePlan();
  const firms = firmPlan();
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <PlanCard
        title={t("home.plans.couples.title")}
        free={couples.free}
        paid={couples.paid}
        paidNote={t("home.plans.couples.paidNote")}
      />
      <PlanCard title={t("home.plans.firms.title")} free={firms.free} paid={firms.paid} />
    </div>
  );
}

/** Покана към фирмите — води към „За фирми“. */
export function FirmsInvite() {
  return (
    <Container className="pb-12">
      <Card tone="tint" className="items-start gap-4 sm:p-8">
        <h2 className="text-26 sm:text-34">{t("home.invite.title")}</h2>
        <p className="max-w-lead text-16 text-muted">{t("home.invite.text")}</p>
        <ButtonLink href={routes.forFirms} size="lg">
          {t("home.invite.action")}
        </ButtonLink>
      </Card>
    </Container>
  );
}
