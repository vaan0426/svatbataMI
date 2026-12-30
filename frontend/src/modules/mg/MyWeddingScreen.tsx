import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { t } from "@/i18n";
import { describeError, errorMessage } from "@/i18n/errors";
import { getCities, getOwnerPartner, getWeddingAnswers, getWeddingBudget, listWeddings } from "@/lib/api";
import type { MeWedding, WeddingBudget } from "@/lib/api/types";
import { todayIso } from "@/lib/format";
import {
  ANSWERS_CHECK,
  ANSWERS_FIELD_PARAM,
  ANSWERS_FILL,
  ANSWERS_HAVE_WEDDING,
  ANSWERS_SAVED,
  BUDGET_PATH,
  coupleDealsPath,
  DONE_PARAM,
  favouritesPath,
  inquiriesPath,
  myWeddingHref,
  peoplePath,
  programmeHref,
  routes,
  signInHref,
  TASKS_PATH,
} from "@/lib/routes";
import { getAccessToken, requireUser } from "@/lib/session";
import { ButtonLink, Card, ErrorState, IconPad, KindIcon, Notice, PageHeader, type SelectOption } from "@/ui";

import type { SetupAnswers } from "./setup/answers";
import { readDraftToSave, readSentMark, readSetupDraft } from "./setup/draft";
import { formValuesFromAnswers, formValuesFromInput } from "./setup/toWedding";
import { InvitationNote } from "./partner/InvitationNote";
import { PartnerBlock } from "./partner/PartnerBlock";
import { coupleRole, doneNote, readDone } from "./partner/view";
import { SummaryBlock } from "./tasks/SummaryBlock";
import { ForgetAnswers, SavedNote } from "./wedding/AnswersNotes";
import { BudgetSummary } from "./wedding/BudgetSummary";
import { whenFailureState } from "./wedding/failure";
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
import { BasicsBlock } from "./wedding/BasicsBlock";
import { WeddingForm } from "./wedding/WeddingForm";
import { WeddingHero } from "./wedding/WeddingHero";

// „Моята сватба“ (модул MG) — първата страница на двойката.
// Без сватба: кратка форма за нова. Със сватба: горната част, частите на подготовката
// с това, което планът позволява, сборът на сметката и „Вашият план“. „Основни данни“ са горе
// (BasicsBlock), а формата им — на своя страница.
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

/** Формата, попълнена от отговорите на въпросите за сватбата. */
interface Prefill {
  /** Откъде са: по това действието решава дали копието на устройството се маха. */
  source: "device" | "profile";
  values: Record<string, string>;
  errors?: Record<string, string>;
}

/** Грешките от сървъра по полета → думите на сайта при същите полета. */
function fieldTexts(problems: Record<string, string[]>, kind: string | undefined): Record<string, string> {
  const { fields } = describeError({ ok: false, status: 400, fieldErrors: problems }, "wedding");
  return whenFailureState({ fieldErrors: fields }, kind).fieldErrors ?? {};
}

function CreateWeddingSection({
  cityOptions,
  emailVerified,
  variant,
  prefill,
  note,
}: {
  cityOptions: SelectOption[] | null;
  emailVerified: boolean;
  variant: CreateVariant;
  prefill?: Prefill | null;
  /** Бележката за отговорите — под заглавието на страницата или на частта за още една сватба. */
  note?: ReactNode;
}) {
  const withHeader = variant === "first";
  // Формата започва наново, щом човекът поиска да я попълни: React не сменя стойностите на показана.
  const formKey = prefill?.source ?? "empty";
  return (
    <>
      {withHeader ? <PageHeader title={t("nav.pages.myWedding")} lead={t("wedding.create.lead")} /> : null}
      {withHeader && note ? <div className="mb-5">{note}</div> : null}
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
            {note}
          </>
        )}
        {emailVerified ? null : <Notice tone="warning">{t("wedding.create.unverified")}</Notice>}
        {prefill ? <p className="text-13 text-muted">{t("answers.wedding.whoSees")}</p> : null}
        <Card>
          <WeddingForm
            key={formKey}
            mode="create"
            cityOptions={cityOptions}
            showBudget
            minDate={todayIso()}
            {...(prefill
              ? { ranges: true, fromAnswers: prefill.source, initial: prefill.values, initialErrors: prefill.errors }
              : {})}
          />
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

/**
 * Отговорите чакат в профила, а имейлът не е потвърден: форма няма, само бележка и изтриване.
 * others — на устройството има други (сменени след изпращането или нови): те не чакат.
 */
function WaitingNotice({ others, onDevice }: { others: boolean; onDevice: boolean }) {
  return (
    <Notice title={t("answers.wedding.waitingTitle")} action={<ForgetAnswers />}>
      {t("answers.wedding.waitingText")}
      {others ? ` ${t("answers.wedding.waitingOther")}` : null}
      {onDevice ? ` ${t("answers.wedding.alsoDevice")}` : null}
    </Notice>
  );
}

/** Отговорите, които чакат в профила: попълнена форма, какво пречи днес и как се изтриват. */
async function waitingOffer(
  token: string,
  citySlugs: readonly string[] | null,
  /** И на устройството има отговори: бутонът под бележката маха и тях. */
  onDevice: boolean,
): Promise<{ prefill: Prefill | null; note: ReactNode }> {
  const stored = await getWeddingAnswers(token);
  if (!stored.ok) return { prefill: null, note: <Notice tone="warning">{t("answers.wedding.answersFailed")}</Notice> };
  if (!stored.data.wedding) return { prefill: null, note: null };
  const values = formValuesFromInput(stored.data.wedding, citySlugs);
  const errors = fieldTexts(stored.data.problems, values.when);
  // „Проверете датата“ не казва защо: за минал ден се казва направо.
  if (errors.date && (values.date ?? "") < todayIso()) errors.date = t("wedding.ranges.chosen.past");
  return {
    prefill: { source: "profile", values, errors },
    note: (
      <Notice tone="warning" title={t("answers.wedding.offerTitle")} action={<ForgetAnswers />}>
        {t("answers.wedding.kept")}
        {onDevice ? ` ${t("answers.wedding.alsoDevice")}` : null}
      </Notice>
    ),
  };
}

/**
 * Отговорите на това устройство: попълнена форма само когато човекът ги е поискал. Устройството
 * може да е общо — иначе се казва само, че ги има, без имена и суми.
 */
function deviceOffer({
  draft,
  wanted,
  emailVerified,
  citySlugs,
  check = null,
  waiting = false,
  anchor = "",
}: {
  draft: SetupAnswers;
  wanted: boolean;
  emailVerified: boolean;
  citySlugs: readonly string[] | null;
  check?: { field: string | null } | null;
  /** И в профила чакат отговори: бутонът под бележката маха и тях. */
  waiting?: boolean;
  /** Къде на страницата е формата (#…), когато не е най-горе. */
  anchor?: string;
}): { prefill: Prefill | null; note: ReactNode } {
  if (!wanted) {
    // Бутоните са под текста, не в action: там два бутона не се пренасят и на телефон излизат от рамката.
    const note = (
      <Notice>
        <div className="flex flex-col gap-3">
          <p>{t("answers.wedding.onDevice")}</p>
          <div className="flex flex-wrap items-center gap-3">
            <ButtonLink href={`${myWeddingHref({ done: ANSWERS_FILL })}${anchor}`} prefetch={false} variant="quiet">
              {t("answers.wedding.fill")}
            </ButtonLink>
            <ForgetAnswers />
          </div>
        </div>
      </Notice>
    );
    return { prefill: null, note };
  }
  const values = formValuesFromAnswers(draft, citySlugs);
  const errors = check?.field ? fieldTexts({ [check.field]: ["invalid"] }, values.when) : undefined;
  if (errors?.date && (values.date ?? "") < todayIso()) errors.date = t("wedding.ranges.chosen.past");
  let text = t(check ? "answers.wedding.check" : "answers.wedding.offerText");
  if (!emailVerified) text = t("answers.wedding.offerUnverified");
  const name = draft.bride && draft.groom ? null : (draft.bride ?? draft.groom);
  return {
    prefill: { source: "device", values, errors },
    note: (
      <Notice tone={check && emailVerified ? "warning" : "info"} title={t("answers.wedding.offerTitle")} action={<ForgetAnswers />}>
        {text}
        {name ? ` ${t("answers.wedding.oneName", { name })}` : null}
        {waiting ? ` ${t("answers.wedding.alsoProfile")}` : null}
      </Notice>
    ),
  };
}

/** Още няма сватба, а има отговори — в профила или на устройството. */
async function firstWedding({
  token,
  cityOptions,
  emailVerified,
  waiting,
  others,
  draft,
  wanted,
  check,
}: {
  token: string;
  cityOptions: SelectOption[] | null;
  emailVerified: boolean;
  /** Отговорите чакат в профила. */
  waiting: boolean;
  /** На устройството има отговори, различни от пратените с регистрацията. */
  others: boolean;
  draft: SetupAnswers | null;
  /** Човекът е поискал отговорите от устройството. */
  wanted: boolean;
  /** Сватбата не стана сама при входа; полето, ако сървърът го е посочил. */
  check: { field: string | null } | null;
}) {
  const form = (prefill: Prefill | null, note?: ReactNode) => (
    <CreateWeddingSection
      cityOptions={cityOptions}
      emailVerified={emailVerified}
      variant="first"
      prefill={prefill}
      note={note}
    />
  );
  const citySlugs = cityOptions?.map((city) => city.value) ?? null;

  if (waiting && !emailVerified) {
    return (
      <>
        <PageHeader title={t("nav.pages.myWedding")} />
        <WaitingNotice others={others} onDevice={draft !== null} />
      </>
    );
  }
  // При входа е поискал точно отговорите от устройството, а те не станаха сватба: показват се те,
  // не по-старите от профила.
  if (waiting && !(check && draft)) {
    const { prefill, note } = await waitingOffer(token, citySlugs, draft !== null);
    return form(prefill, note);
  }
  if (!draft) return form(null);
  const { prefill, note } = deviceOffer({ draft, wanted, emailVerified, citySlugs, check, waiting });
  return form(prefill, note);
}

/** Бележката след действие с поканата, проверена с положението сега. */
async function partnerNote(
  token: string,
  query: Record<string, string | string[] | undefined>,
  role: ReturnType<typeof coupleRole>,
  wedding: number | undefined,
): Promise<string | null> {
  const done = readDone(query);
  if (!done) return null;
  const now = role === "owner" && wedding !== undefined ? await getOwnerPartner(token, wedding) : null;
  return doneNote(done, role, now?.ok ? now.data.state : null);
}

export async function MyWeddingScreen({
  query = {},
}: { query?: Record<string, string | string[] | undefined> } = {}) {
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
  // Пробният профил нито чете отговорите, нито показва нещо за тях.
  const answers = readOnly ? "" : (session.user.wedding_answers ?? "");
  const draft = readOnly ? null : await readSetupDraft();
  const done = readOnly ? undefined : query[DONE_PARAM];
  // Поискал ги е: току-що при „Запазете“ или „Вход“, или с „Попълнете формата с тях“ тук.
  const wanted = draft !== null && (done === ANSWERS_CHECK || done === ANSWERS_FILL || (await readDraftToSave()) !== null);
  const waiting = answers === "waiting";
  // След „не се пазят“ ("past") не се знае чии са чакащите: за тези на устройството не се твърди нищо.
  const mark = waiting && draft ? await readSentMark() : true;
  const others = mark === false || mark === "old";
  const role = coupleRole(picked?.me);
  // Какво стана с поканата (?gotovo=) — и без сватба: напусналият може да остане без своя.
  const partnerDone = readOnly ? null : await partnerNote(token, query, role, picked?.wedding.id);
  const invited =
    !readOnly && session.user.email_verified ? await InvitationNote({ token }) : null;
  const partnerNotes =
    partnerDone || invited ? (
      <>
        {partnerDone ? <Notice tone="success">{partnerDone}</Notice> : null}
        {invited}
      </>
    ) : null;
  if (!picked) {
    if (readOnly) return <PageHeader title={t("nav.pages.myWedding")} />;
    const field = query[ANSWERS_FIELD_PARAM];
    // Вика се направо (не като елемент), както SummaryBlock.
    const first = await firstWedding({
      token,
      cityOptions,
      emailVerified: session.user.email_verified,
      waiting,
      others,
      draft,
      wanted,
      check: done === ANSWERS_CHECK ? { field: typeof field === "string" ? field : null } : null,
    });
    return (
      <>
        {partnerNotes ? <div className="mb-5 flex flex-col gap-4">{partnerNotes}</div> : null}
        {first}
      </>
    );
  }

  const { wedding, me } = picked;
  const cityName = wedding.city ? (cityOptions?.find((city) => city.value === wedding.city)?.label ?? null) : null;
  let budget: { ok: true; data: WeddingBudget } | { ok: false; message: string } | null = null;
  if (hasRight(me, "budget:read")) {
    const result = await getWeddingBudget(token, wedding.id);
    budget = result.ok ? result : { ok: false, message: errorMessage(result, "wedding") };
  }
  const passed = !isActiveWedding(wedding);
  const createVariant = extraCreateVariant({
    readOnly,
    passed,
    role: me?.my_role ?? null,
    ownsAnActive: session.weddings.some((item) => item.my_role === "owner" && isActiveWedding({ date: item.date })),
  });

  // Отговорите в профила може още да чакат, макар че човекът вече вижда сватба (например е поканен
  // в чужда): той пак ги вижда и може да ги изтрие.
  const verified = session.user.email_verified;
  const citySlugs = cityOptions?.map((city) => city.value) ?? null;
  // Непотвърден имейл с чакащи отговори: сватбата ще стане сама, форма не се предлага.
  const extra = waiting && !verified ? null : createVariant;
  let offer: { prefill: Prefill | null; note: ReactNode } = { prefill: null, note: null };
  if (extra && waiting) offer = await waitingOffer(token, citySlugs, draft !== null);
  else if (extra && draft) offer = deviceOffer({ draft, wanted, emailVerified: verified, citySlugs, anchor: "#create-title" });
  const have = done === ANSWERS_HAVE_WEDDING;
  // При приелия поканата сватбата от отговорите е неговата, а тя стои скрита (казва го PartnerBlock).
  const saved = !have && role !== "partner" && (answers === "saved" || done === ANSWERS_SAVED);
  const shared = role === "partner" && !passed;
  // Копието на устройството никога не се трие мълчаливо: казва се, че е там, без имена и суми (общо
  // устройство). Другите бележки с „Изтрийте отговорите“ махат и него и сами го казват.
  const onDevice = draft !== null && !waiting && !offer.note;
  // Своята сватба на другия от двойката: запазена, но не се показва.
  const ownTitle =
    role === "partner"
      ? (list.data.results.find(
          (item) =>
            item.id !== wedding.id &&
            isActiveWedding(item) &&
            session.weddings.some((mine) => mine.id === item.id && mine.my_role === "owner"),
        )?.title ?? null)
      : null;

  return (
    <div className="flex flex-col gap-8 pb-8">
      {partnerNotes}
      {saved ? <SavedNote canHide={answers === "saved"} /> : null}
      {have ? (
        <Notice action={onDevice ? <ForgetAnswers /> : null}>
          {t(shared ? "answers.wedding.haveShared" : "answers.wedding.haveWedding")}
          {onDevice ? ` ${t(role === "partner" ? "answers.wedding.stillHereShared" : "answers.wedding.stillHere")}` : null}
          {onDevice && verified && hasRight(me, "profile:write") ? ` ${t("answers.wedding.changeInBasics")}` : null}
        </Notice>
      ) : null}
      {onDevice && !have ? (
        <Notice action={<ForgetAnswers />}>{t(saved ? "answers.wedding.stillHere" : "answers.wedding.onDevice")}</Notice>
      ) : null}
      {waiting && !verified ? <WaitingNotice others={others} onDevice={draft !== null} /> : null}
      {waiting && verified && !extra ? (
        <Notice action={<ForgetAnswers />}>
          {t("answers.wedding.leftover")}
          {draft ? ` ${t("answers.wedding.alsoDevice")}` : null}
        </Notice>
      ) : null}

      <WeddingHero wedding={wedding} me={me} cityName={cityName} />

      <BasicsBlock wedding={wedding} me={me} cityName={cityName} />

      {role
        ? await PartnerBlock({
            token,
            wedding: wedding.id,
            role,
            query,
            demo: readOnly,
            verified,
            passed,
            ownTitle,
          })
        : null}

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

      <section aria-labelledby="plan-title" className="flex flex-col gap-4">
        <SectionTitle id="plan-title">{t("wedding.plan.title")}</SectionTitle>
        <PlanBlock plan={me?.plan} />
      </section>

      {extra ? (
        <CreateWeddingSection
          cityOptions={cityOptions}
          emailVerified={verified}
          variant={extra}
          prefill={offer.prefill}
          note={offer.note}
        />
      ) : null}
    </div>
  );
}
