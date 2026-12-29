import Link from "next/link";
import { redirect } from "next/navigation";

import { t } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { getCities, getWeddingBudget, listWeddings } from "@/lib/api";
import type { MeWedding, WeddingBudget } from "@/lib/api/types";
import { todayIso } from "@/lib/format";
import {
  BUDGET_PATH,
  coupleDealsPath,
  favouritesPath,
  inquiriesPath,
  peoplePath,
  programmeHref,
  routes,
  signInHref,
  TASKS_PATH,
} from "@/lib/routes";
import { getAccessToken, requireUser } from "@/lib/session";
import { ButtonLink, Card, ErrorState, IconPad, KindIcon, Notice, PageHeader, type SelectOption } from "@/ui";

import { SummaryBlock } from "./tasks/SummaryBlock";
import { BudgetSummary } from "./wedding/BudgetSummary";
import { weddingFormValues } from "./wedding/form";
import { PlanBlock } from "./wedding/PlanBlock";
import {
  extraCreateVariant,
  featureAllowance,
  hasRight,
  isActiveWedding,
  pickWedding,
  type CreateVariant,
} from "./wedding/plan";
import { PlanningTile } from "./wedding/PlanningTile";
import { WeddingForm } from "./wedding/WeddingForm";
import { WeddingHero } from "./wedding/WeddingHero";

// „Моята сватба“ (модул MG) — първата страница на двойката.
// Без сватба: кратка форма за нова. Със сватба: горната част, частите на подготовката
// с това, което планът позволява, сборът на сметката, основните данни и „Вашият план“.
// Пробният профил е само за разглеждане: без форми за нова сватба и за промяна (бележката
// за него е в рамката след вход).

function SectionTitle({ id, children }: { id: string; children: string }) {
  return (
    <h2 id={id} className="text-26">
      {children}
    </h2>
  );
}

function BusinessAccountNotice() {
  return (
    <>
      <PageHeader title={t("nav.pages.myWedding")} />
      <Notice
        title={t("wedding.business.title")}
        action={
          <ButtonLink href={routes.myFirm} variant="quiet">
            {t("wedding.business.link")}
          </ButtonLink>
        }
      >
        {t("wedding.business.text")}
      </Notice>
    </>
  );
}

function CreateWeddingSection({
  cityOptions,
  emailVerified,
  variant,
}: {
  cityOptions: SelectOption[] | null;
  emailVerified: boolean;
  variant: CreateVariant;
}) {
  const withHeader = variant === "first";
  return (
    <>
      {withHeader ? <PageHeader title={t("nav.pages.myWedding")} lead={t("wedding.create.lead")} /> : null}
      <section aria-labelledby="create-title" className="flex flex-col gap-4">
        {withHeader ? (
          <h2 id="create-title" className="text-26">
            {t("wedding.create.title")}
          </h2>
        ) : (
          <>
            <SectionTitle id="create-title">
              {variant === "own" ? t("wedding.create.ownTitle") : t("wedding.create.passedTitle")}
            </SectionTitle>
            <p className="text-14 text-muted">
              {variant === "own" ? t("wedding.create.ownText") : t("wedding.create.passedText")}
            </p>
          </>
        )}
        {emailVerified ? null : <Notice tone="warning">{t("wedding.create.unverified")}</Notice>}
        <Card>
          <WeddingForm mode="create" cityOptions={cityOptions} showBudget minDate={todayIso()} />
        </Card>
      </section>
    </>
  );
}

function PlanningParts({ me }: { me: MeWedding | null }) {
  const features = me?.features ?? {};
  const detailedList = featureAllowance("guest_details", features.guest_details);
  const canBudget = hasRight(me, "budget:read");
  return (
    <section aria-labelledby="parts-title" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <SectionTitle id="parts-title">{t("wedding.parts.title")}</SectionTitle>
        <p className="text-14 text-muted">{t("wedding.parts.lead")}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <PlanningTile
          icon={<IconPad name="search" />}
          title={t("wedding.parts.search.title")}
          text={t("wedding.parts.search.text")}
          ready
          free
          action={
            <ButtonLink href={routes.search} variant="quiet">
              {t("wedding.parts.search.action")}
            </ButtonLink>
          }
        />
        <PlanningTile
          icon={<IconPad name="favourite" />}
          title={t("favourites.title")}
          text={t("favourites.tile.text")}
          ready
          free
          noAccess={!hasRight(me, "inquiries:read")}
          action={
            hasRight(me, "inquiries:read") ? (
              <ButtonLink href={favouritesPath} prefetch={false} variant="quiet">
                {t("favourites.tile.action")}
              </ButtonLink>
            ) : null
          }
        />
        <PlanningTile
          icon={<IconPad name="guests" />}
          title={t("wedding.parts.guests.title")}
          text={t("wedding.parts.guests.text")}
          ready
          free
          // Детайлният списък още го няма: без „Досега: 0 от …“ до пълния безплатен списък.
          allowance={detailedList ? { ...detailedList, usage: null } : null}
          allowanceLabel={t("wedding.allowance.detailedList")}
          noAccess={!hasRight(me, "guests:read")}
          action={
            hasRight(me, "guests:read") ? (
              <ButtonLink href={peoplePath} prefetch={false} variant="quiet">
                {t("wedding.parts.guests.action")}
              </ButtonLink>
            ) : null
          }
        />
        <PlanningTile
          icon={<KindIcon kind="invitations" />}
          title={t("wedding.parts.invitations.title")}
          text={t("wedding.parts.invitations.text")}
          allowance={featureAllowance("invitations", features.invitations)}
          noAccess={!hasRight(me, "invitations:read")}
        />
        <PlanningTile
          icon={<IconPad name="seating" />}
          title={t("wedding.parts.seating.title")}
          text={t("wedding.parts.seating.text")}
          allowance={featureAllowance("seating", features.seating)}
          noAccess={!hasRight(me, "seating:read")}
        />
        <PlanningTile
          icon={<IconPad name="tasks" />}
          title={t("wedding.parts.tasks.title")}
          text={t("wedding.parts.tasks.text")}
          ready
          free
          noAccess={!hasRight(me, "tasks:read")}
          action={
            hasRight(me, "tasks:read") ? (
              <ButtonLink href={TASKS_PATH} variant="quiet">
                {t("tasks.open")}
              </ButtonLink>
            ) : null
          }
        />
        <PlanningTile
          icon={<IconPad name="budget" />}
          title={t("wedding.parts.budget.title")}
          text={t("wedding.parts.budget.text")}
          ready
          free
          allowance={featureAllowance("budget_detailed", features.budget_detailed)}
          allowanceLabel={t("wedding.allowance.detailedBudget")}
          noAccess={!canBudget}
          action={
            canBudget ? (
              <ButtonLink href={BUDGET_PATH} prefetch={false} variant="quiet">
                {t("wedding.parts.budget.action")}
              </ButtonLink>
            ) : null
          }
        />
        <PlanningTile
          icon={<IconPad name="inquiry" />}
          title={t("wedding.parts.inquiries.title")}
          text={t("wedding.parts.inquiries.text")}
          ready
          free
          noAccess={!hasRight(me, "inquiries:read")}
          action={
            hasRight(me, "inquiries:read") ? (
              <ButtonLink href={inquiriesPath} prefetch={false} variant="quiet">
                {t("wedding.parts.inquiries.action")}
              </ButtonLink>
            ) : null
          }
        />
        <PlanningTile
          icon={<IconPad name="offer" />}
          title={t("deals.tile.title")}
          text={t("deals.tile.text")}
          ready
          free
          noAccess={!hasRight(me, "inquiries:read")}
          action={
            hasRight(me, "inquiries:read") ? (
              <ButtonLink href={coupleDealsPath} prefetch={false} variant="quiet">
                {t("deals.tile.action")}
              </ButtonLink>
            ) : null
          }
        />
        <PlanningTile
          icon={<IconPad name="clock" />}
          title={t("programme.tile.title")}
          text={t("programme.tile.text")}
          ready
          free
          noAccess={!hasRight(me, "tasks:read")}
          action={
            hasRight(me, "tasks:read") ? (
              <ButtonLink href={programmeHref} prefetch={false} variant="quiet">
                {t("programme.tile.action")}
              </ButtonLink>
            ) : null
          }
        />
      </div>
    </section>
  );
}

export async function MyWeddingScreen() {
  const session = await requireUser(routes.myWedding);
  if (session.kind === "business") return <BusinessAccountNotice />;

  const token = await getAccessToken();
  if (!token) redirect(signInHref(routes.myWedding));

  const [list, cities] = await Promise.all([listWeddings(token), getCities()]);
  const readOnly = session.isDemo;
  if (!list.ok) {
    return (
      <>
        <PageHeader title={t("nav.pages.myWedding")} />
        <ErrorState retryHref={routes.myWedding}>{errorMessage(list, "wedding")}</ErrorState>
      </>
    );
  }

  const cityOptions: SelectOption[] | null = cities.ok
    ? cities.data.map((city) => ({ value: city.slug, label: city.name }))
    : null;
  const picked = pickWedding(session.weddings, list.data.results);
  if (!picked) {
    if (readOnly) return <PageHeader title={t("nav.pages.myWedding")} />;
    return <CreateWeddingSection cityOptions={cityOptions} emailVerified={session.user.email_verified} variant="first" />;
  }

  const { wedding, me } = picked;
  const cityName = wedding.city ? (cityOptions?.find((city) => city.value === wedding.city)?.label ?? null) : null;
  let budget: { ok: true; data: WeddingBudget } | { ok: false; message: string } | null = null;
  if (hasRight(me, "budget:read")) {
    const result = await getWeddingBudget(token, wedding.id);
    budget = result.ok ? result : { ok: false, message: errorMessage(result, "wedding") };
  }
  const canEdit = hasRight(me, "profile:write");
  const passed = !isActiveWedding(wedding);
  const createVariant = extraCreateVariant({
    readOnly,
    passed,
    role: me?.my_role ?? null,
    ownsAnActive: session.weddings.some((item) => item.my_role === "owner" && isActiveWedding({ date: item.date })),
  });

  return (
    <div className="flex flex-col gap-8 pb-8">
      <WeddingHero wedding={wedding} me={me} cityName={cityName} />

      {hasRight(me, "tasks:read") ? await SummaryBlock({ token, wedding: wedding.id }) : null}

      <PlanningParts me={me} />

      {budget ? (
        <section aria-labelledby="budget-title" className="flex scroll-mt-4 flex-col gap-4">
          <SectionTitle id="budget-title">{t("wedding.budget.title")}</SectionTitle>
          {budget.ok ? (
            <>
              <BudgetSummary budget={budget.data} />
              <Link href={BUDGET_PATH} prefetch={false} className="inline-flex min-h-11 items-center self-start font-bold underline">
                {t("budget.allLink")}
              </Link>
            </>
          ) : (
            <ErrorState title={t("wedding.budget.failed")} retryHref={routes.myWedding}>
              {budget.message}
            </ErrorState>
          )}
        </section>
      ) : null}

      {readOnly ? null : (
        <section aria-labelledby="edit-title" className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <SectionTitle id="edit-title">{t("wedding.edit.title")}</SectionTitle>
            <p className="text-14 text-muted">{canEdit ? t("wedding.edit.lead") : t("wedding.edit.readOnly")}</p>
          </div>
          {canEdit ? (
            <Card>
              {session.user.email_verified ? null : <Notice tone="warning">{t("wedding.create.unverified")}</Notice>}
              <WeddingForm
                mode="edit"
                weddingId={wedding.id}
                initial={weddingFormValues(wedding)}
                cityOptions={cityOptions}
                showBudget={hasRight(me, "budget:write")}
              />
            </Card>
          ) : null}
        </section>
      )}

      <section aria-labelledby="plan-title" className="flex flex-col gap-4">
        <SectionTitle id="plan-title">{t("wedding.plan.title")}</SectionTitle>
        <PlanBlock plan={me?.plan} />
      </section>

      {createVariant ? (
        <CreateWeddingSection cityOptions={cityOptions} emailVerified={session.user.email_verified} variant={createVariant} />
      ) : null}
    </div>
  );
}
