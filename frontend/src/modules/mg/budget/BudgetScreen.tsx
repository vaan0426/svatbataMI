import Link from "next/link";
import type { ReactNode } from "react";

import { t } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { getTask, getTrackState, getWeddingBudget } from "@/lib/api";
import type { WeddingBudgetFull } from "@/lib/api/budget";
import type { BudgetLine } from "@/lib/api/tasks";
import { BUDGET_ADD_ANCHOR, BUDGET_PATH, budgetHref, routes, taskHref, tasksHref } from "@/lib/routes";
import { categoryLabel } from "@/lib/categories";
import { formatMoney } from "@/lib/format";
import { ButtonLink, Card, EmptyState, ErrorState, KindIcon, Notice, type SelectOption } from "@/ui";

import { ActionNote } from "../tasks/ActionNote";
import { kindOptions } from "../tasks/context";
import { Head } from "../tasks/Head";
import { loadedPrice } from "../tasks/money";
import { findBudgetWedding } from "./access";
import { BudgetCard } from "./BudgetCard";
import { DealsCard } from "./DealsCard";
import { DeleteLine } from "./DeleteLine";
import { DetailedCard } from "./DetailedCard";
import { lineValues, VENUE_KIND } from "./form";
import { LineForm } from "./LineForm";
import { LineGroups } from "./LineGroups";
import { TaskLineForm } from "./TaskLineForm";
import { readStep, type Query } from "./view";

// „Разходи“ (модул MG): сметнатото спрямо бюджета и разходите по вид. Пробният профил вижда
// всичко без форми. Промяната и триенето на ред са отделни стъпки на същия адрес
// (?promyana=…, ?iztrivane=…); чужд, скрит или изтрит ред показва самия списък.

function Screen({
  eyebrow,
  back = routes.myWedding,
  backLabel = t("tasks.back"),
  title = t("nav.pages.budget"),
  head,
  children,
}: {
  eyebrow?: string;
  back?: string;
  backLabel?: string;
  title?: string;
  head?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-8 pb-8">
      <Head back={back} backLabel={backLabel} eyebrow={eyebrow} title={title}>
        {head}
      </Head>
      {children}
    </div>
  );
}

/** Видовете за разход: без залата (тя се смята отделно) и винаги с „Други“. */
async function lineKinds(current = ""): Promise<SelectOption[]> {
  const kinds = (await kindOptions(current)).filter((option) => option.value !== VENUE_KIND);
  if (!kinds.some((option) => option.value === "other")) kinds.push({ value: "other", label: categoryLabel("other") });
  return kinds;
}

export async function BudgetScreen({ query }: { query: Query }) {
  const found = await findBudgetWedding();
  if (found.status === "none") {
    return (
      <Screen>
        <Notice
          title={t("budget.noWedding.title")}
          action={
            <ButtonLink href={routes.myWedding} variant="quiet">
              {t("budget.noWedding.action")}
            </ButtonLink>
          }
        >
          {t("budget.noWedding.text")}
        </Notice>
      </Screen>
    );
  }
  if (found.status === "failed") {
    return (
      <Screen>
        <ErrorState retryHref={BUDGET_PATH}>{found.message}</ErrorState>
      </Screen>
    );
  }

  const { token, wedding, canRead, canWrite, unverified, canEditBudget } = found;
  if (!canRead) {
    return (
      <Screen eyebrow={wedding.title}>
        <Notice>{t("budget.noAccess")}</Notice>
      </Screen>
    );
  }

  const result = await getWeddingBudget(token, wedding.id);
  if (!result.ok) {
    return (
      <Screen eyebrow={wedding.title}>
        <ErrorState title={t("wedding.budget.failed")} retryHref={BUDGET_PATH}>
          {errorMessage(result, "wedding")}
        </ErrorState>
      </Screen>
    );
  }
  const budget: WeddingBudgetFull = result.data;
  const lines = budget.lines ?? [];

  const step = readStep(query);
  const wanted = canWrite ? (step.remove ?? step.edit) : null;
  const line = wanted === null ? undefined : lines.find((row) => row.id === wanted);
  if (line) {
    const stepScreen = (title: string, children: ReactNode) => (
      <Screen back={BUDGET_PATH} backLabel={t("common.back")} eyebrow={wedding.title} title={title}>
        {children}
      </Screen>
    );
    if (step.remove !== null) {
      return stepScreen(
        t("budget.remove.title"),
        <DeleteLine
          wedding={wedding.id}
          line={line.id}
          name={line.title}
          fromTask={line.task !== null}
          cancelHref={BUDGET_PATH}
        />,
      );
    }
    if (line.task !== null) {
      return stepScreen(
        t("budget.form.editTitle"),
        await TaskLineStep({ token, wedding: wedding.id, line, task: line.task, currency: budget.currency }),
      );
    }
    const kinds = await lineKinds(line.category);
    return stepScreen(
      t("budget.form.editTitle"),
      <Card>
        <LineForm
          key={line.id}
          wedding={wedding.id}
          kinds={kinds}
          line={{ id: line.id, values: lineValues(line), hidden: line.is_private }}
          cancelHref={BUDGET_PATH}
        />
      </Card>,
    );
  }

  // Ключът на формата за нов разход е поредното действие: след запис тя започва наново.
  const missing = wanted !== null;
  const note = missing ? t("budget.done.missing") : step.note;
  const [kinds, tracks] = canWrite ? await Promise.all([lineKinds(), getTrackState(token, wedding.id)]) : [[], null];

  return (
    <Screen
      eyebrow={wedding.title}
      head={
        <>
          <p className="max-w-lead text-16 text-muted">{t("budget.lead")}</p>
          {canWrite ? (
            <div className="pt-1">
              <a
                href={`#${BUDGET_ADD_ANCHOR}`}
                className="motion-nudge inline-flex min-h-11 items-center rounded-full border border-main bg-surface px-5 text-14 font-bold text-main no-underline hover:bg-tint"
              >
                {t("budget.addLink")}
              </a>
            </div>
          ) : null}
        </>
      }
    >
      {note ? (
        <ActionNote
          key={step.turn ?? "note"}
          tone={missing || step.missing ? "warning" : "success"}
          arrived={step.turn !== undefined}
        >
          {note}
        </ActionNote>
      ) : null}
      {unverified ? <Notice tone="warning">{t("budget.unverified")}</Notice> : null}

      <BudgetCard budget={budget} changeHref={canEditBudget ? `${routes.myWedding}#edit-title` : null} />

      {lines.length > 0 ? (
        <LineGroups lines={lines} groups={budget.groups} currency={budget.currency} canWrite={canWrite} />
      ) : (
        <EmptyState title={t("budget.empty.title")}>{t("budget.empty.text")}</EmptyState>
      )}

      <DealsCard deals={budget.deals} currency={budget.currency} />

      {canWrite ? (
        <section id={BUDGET_ADD_ANCHOR} aria-labelledby="add-line-title" className="flex scroll-mt-4 flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 id="add-line-title" className="text-26">
              {t("budget.form.addTitle")}
            </h2>
            <p className="max-w-lead text-14 text-muted">{t("budget.form.addLead")}</p>
          </div>
          <Card>
            <LineForm
              key={step.turn ?? "new"}
              wedding={wedding.id}
              kinds={kinds}
              canHide={tracks?.ok === true && Boolean(tracks.data.my_track)}
            />
          </Card>
        </section>
      ) : null}

      <DetailedCard />
    </Screen>
  );
}

/** Разход от задача: името и договорената цена идват от нея и се сменят там. */
async function TaskLineStep({
  token,
  wedding,
  line,
  task,
  currency,
}: {
  token: string;
  wedding: number;
  line: BudgetLine;
  task: number;
  currency: string;
}) {
  const result = await getTask(token, wedding, task);
  const row = result.ok ? result.data : null;
  // Задачата вече е за залата: тя не е ред в разходите и редът може само да се изтрие.
  const venue = row?.category === VENUE_KIND;
  // „Избрахме тази“ и „Впиши фирма“ ги има за отворена задача с вид фирма.
  const firmStep =
    row && row.category && row.status !== "skipped"
      ? row.business
        ? tasksHref({ choose: row.id, firm: row.business })
        : tasksHref({ typeIn: row.id })
      : null;
  const agreed = loadedPrice(line.agreed);

  return (
    <Card>
      <div className="flex items-start gap-3">
        <KindIcon kind={line.category} />
        <dl className="flex min-w-0 flex-col gap-2 [overflow-wrap:anywhere]">
          <div>
            <dt className="text-13 font-bold text-muted">{t("budget.taskForm.name")}</dt>
            <dd className="text-18 font-bold">{line.title}</dd>
          </div>
          <div>
            <dt className="text-13 font-bold text-muted">{t("budget.taskForm.agreed")}</dt>
            <dd className="text-16 font-bold">
              {agreed ? formatMoney(agreed, currency) : t("budget.taskForm.noAgreed")}
            </dd>
          </div>
        </dl>
      </div>
      <Link
        href={firmStep ?? taskHref(task)}
        prefetch={false}
        className="inline-flex min-h-11 items-center self-start font-bold underline"
      >
        {firmStep && !venue ? t("budget.taskForm.change") : t("budget.taskForm.toTask")}
      </Link>
      {venue ? (
        <>
          <Notice tone="warning">{t("budget.refusals.venue")}</Notice>
          <ButtonLink href={budgetHref({ remove: line.id })} prefetch={false} variant="quiet" className="self-start">
            {t("budget.remove.submit")}
          </ButtonLink>
        </>
      ) : (
        <>
          <p className="text-14 text-muted">{t("budget.taskForm.lead")}</p>
          <TaskLineForm wedding={wedding} line={line.id} values={lineValues(line)} cancelHref={BUDGET_PATH} />
        </>
      )}
    </Card>
  );
}
