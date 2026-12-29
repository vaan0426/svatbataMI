import { redirect } from "next/navigation";

import { t, tn } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { getTask, listTasks } from "@/lib/api";
import { ORIGIN_COUPLE, type Task } from "@/lib/api/tasks";
import { routes } from "@/lib/routes";
import { ButtonLink, Card, EmptyState, ErrorState, Notice, PAGE_SIZE, Pagination, pageCount } from "@/ui";

import { findTaskWedding } from "./access";
import { ActionNote } from "./ActionNote";
import { formContext, keptList } from "./context";
import { DeleteTask } from "./DeleteTask";
import { loadFirmData, type FirmData } from "./firmData";
import { FirmPart } from "./FirmPart";
import { FirmStep } from "./FirmStep";
import { taskFormValues } from "./form";
import { Head, ScreenHead } from "./Head";
import { PlanScreen } from "./PlanScreen";
import { PlanTabs } from "./PlanTabs";
import { SentFailedNote } from "./SentFailedNote";
import { TaskFilters } from "./TaskFilters";
import { TaskForm } from "./TaskForm";
import { TaskRow } from "./TaskRow";
import { isFiltered, readStep, readView, viewFields, viewHref, viewQuery, type Query, type TaskView } from "./view";

// „Задачи“ (модул MG): един списък за сватбата, в реда, в който го дава сървърът.
// Пробният профил и помощник без право за промяна виждат списъка без форми. Промяната и
// триенето на своя задача са отделни стъпки на същия адрес (?promyana=…, ?iztrivane=…).
//
// „Моят план“ (?plan=…) е отделна част на екрана, само за двамата — PlanScreen.
// Фирмата за задача е в реда ѝ (FirmPart); „Избрахме тази“ и „Впиши фирма“ са стъпки (FirmStep).
// С ?zadacha=<номер> се показва само тази задача (OneTask); натам води връзката от запитване.

/** Мястото на формата за нова задача в страницата. */
const ADD_ANCHOR = "nova-zadacha";

function NoWedding() {
  return (
    <div className="flex flex-col gap-6 pb-8">
      <ScreenHead />
      <Notice
        title={t("tasks.noWedding.title")}
        action={
          <ButtonLink href={routes.myWedding} variant="quiet">
            {t("tasks.noWedding.action")}
          </ButtonLink>
        }
      >
        {t("tasks.noWedding.text")}
      </Notice>
    </div>
  );
}

export async function TasksScreen({ query }: { query: Query }) {
  const found = await findTaskWedding();
  let view = readView(query);
  if (found.status === "none") return <NoWedding />;
  if (found.status === "failed") {
    return (
      <div className="flex flex-col gap-6 pb-8">
        <ScreenHead />
        <ErrorState retryHref={viewHref(view)}>{found.message}</ErrorState>
      </div>
    );
  }

  const { session, token, wedding, canRead, canWrite, isCouple, unverified, canSeeCosts, canSeeInquiries } = found;
  if (!canRead) {
    return (
      <div className="flex flex-col gap-6 pb-8">
        <ScreenHead eyebrow={wedding.title} />
        <Notice>{t("tasks.noAccess")}</Notice>
      </div>
    );
  }

  // Помощникът няма „Моят план“: за него такъв адрес показва общия списък.
  if (view.mine && !isCouple) view = { show: "all", list: "all", page: 1 };
  const step = readStep(query);
  let here = viewHref(view);
  let fields = viewFields(view);
  let missing = false;

  // Стъпките за запис са само за човек, който може да пише: промяна и триене — на своя задача;
  // фирмата („Избрахме тази“, „Впиши фирма“) — от двамата, за задача с вид фирма. Всичко друго —
  // чужда, скрита или изтрита задача — показва самия списък.
  const own = step.remove ?? step.edit;
  const wanted = canWrite ? (own ?? (isCouple ? (step.choose ?? step.typeIn) : null)) : null;
  if (wanted !== null) {
    const result = await getTask(token, wedding.id, wanted);
    if (!result.ok && result.status === 404) missing = true;
    else if (!result.ok) {
      return (
        <div className="flex flex-col gap-6 pb-8">
          <ScreenHead eyebrow={wedding.title} />
          <ErrorState retryHref={here}>{errorMessage(result)}</ErrorState>
        </div>
      );
    } else if (own === null) {
      const task = result.data;
      // „Избрахме тази“ търси фирми, затова иска вид, който търсачката показва; сумите на вече
      // избраната фирма се променят и след затваряне на вида.
      if (task.category && task.status !== "skipped" && (step.typeIn !== null || task.search || task.business)) {
        return FirmStep({ task, step, view, token, wedding, canSeeCosts });
      }
    } else if (result.data.origin === ORIGIN_COUPLE) {
      const task = result.data;
      const stepHead = (title: string) => (
        <Head back={here} backLabel={t("common.back")} eyebrow={wedding.title} title={title} />
      );
      if (step.remove !== null) {
        return (
          <div className="flex flex-col gap-6 pb-8">
            {stepHead(t("tasks.remove.title"))}
            <DeleteTask wedding={wedding.id} task={task.id} name={task.title} view={fields} cancelHref={here} />
          </div>
        );
      }
      const context = await formContext(token, wedding.id, task.category);
      return (
        <div className="flex flex-col gap-6 pb-8">
          {stepHead(t("tasks.form.editTitle"))}
          <Card>
            <TaskForm
              key={task.id}
              mode="edit"
              wedding={wedding.id}
              task={task.id}
              kinds={context.kinds}
              myTrack={context.myTrack}
              defaultHidden={context.defaultHidden}
              keptList={keptList(task, context)}
              wasPrivate={task.is_private}
              view={fields}
              initial={taskFormValues(task)}
              cancelHref={here}
            />
          </Card>
        </div>
      );
    }
  }

  if (view.only !== undefined) {
    const result = await getTask(token, wedding.id, view.only);
    if (result.ok) {
      const task = result.data;
      const firms = await loadFirmData(token, wedding.id, [task], { canSeeCosts, canSeeInquiries });
      return (
        <OneTask
          task={task}
          view={view}
          wedding={wedding}
          note={missing ? t("tasks.done.missing") : step.note}
          warning={missing || step.missing}
          turn={step.turn}
          canWrite={canWrite}
          isCouple={isCouple}
          unverified={unverified}
          onlyLook={!canWrite && !unverified && !session.isDemo}
          firms={firms}
        />
      );
    }
    if (result.status !== 404) {
      return (
        <div className="flex flex-col gap-6 pb-8">
          <ScreenHead eyebrow={wedding.title} />
          <ErrorState retryHref={here}>{errorMessage(result)}</ErrorState>
        </div>
      );
    }
    // Няма я или е скрита от този човек (едно и също): целият списък с бележката.
    missing = true;
    view = { show: "all", list: "all", page: 1 };
    here = viewHref(view);
    fields = viewFields(view);
  }

  if (view.mine) {
    // Извиква се като функция: екранът се сглобява докрай тук, както останалите стъпки.
    return PlanScreen({
      view,
      step: missing ? { ...step, note: t("tasks.done.missing"), missing: true } : step,
      token,
      wedding,
      canWrite,
      unverified,
      isDemo: session.isDemo,
      canSeeCosts,
      canSeeInquiries,
    });
  }

  const list = await listTasks(token, wedding.id, viewQuery(view));
  if (!list.ok) {
    // Страница след последната (например след триене на единствения ред на нея): към първата,
    // заедно с бележката за стореното.
    if (list.status === 404 && view.page > 1) {
      redirect(viewHref({ ...view, page: 1 }, { done: step.code, turn: step.turn }));
    }
    return (
      <div className="flex flex-col gap-6 pb-8">
        <ScreenHead eyebrow={wedding.title} />
        <ErrorState retryHref={here}>{errorMessage(list)}</ErrorState>
      </div>
    );
  }
  const [context, firms] = await Promise.all([
    canWrite ? formContext(token, wedding.id) : null,
    loadFirmData(token, wedding.id, list.data.results, { canSeeCosts, canSeeInquiries }),
  ]);
  const note = missing ? t("tasks.done.missing") : step.note;

  return (
    <div className="flex flex-col gap-8 pb-8">
      <ScreenHead eyebrow={wedding.title}>
        <p className="max-w-lead text-16 text-muted">{t("tasks.lead")}</p>
        {isCouple ? <PlanTabs mine={false} /> : null}
        {canWrite ? (
          <div className="pt-1">
            <a
              href={`#${ADD_ANCHOR}`}
              className="motion-nudge inline-flex min-h-11 items-center rounded-full border border-main bg-surface px-5 text-14 font-bold text-main no-underline hover:bg-tint"
            >
              {t("tasks.addLink")}
            </a>
          </div>
        ) : null}
      </ScreenHead>

      {note ? (
        <ActionNote
          key={step.turn ?? "note"}
          tone={missing || step.missing ? "warning" : "success"}
          arrived={step.turn !== undefined}
        >
          {note}
        </ActionNote>
      ) : null}
      {unverified ? <Notice tone="warning">{t("tasks.unverified")}</Notice> : null}
      {!canWrite && !unverified && !session.isDemo ? <Notice>{t("tasks.onlyLook")}</Notice> : null}
      {firms.inquiriesComplete ? null : <SentFailedNote retryHref={here} />}
      {isCouple && context?.tracks?.can_start?.length ? (
        <Notice
          title={t("tasks.plan.notice.title")}
          action={
            <ButtonLink href={viewHref({ show: "all", list: "all", page: 1, mine: true })} prefetch={false} variant="quiet">
              {t("tasks.plan.notice.action")}
            </ButtonLink>
          }
        >
          {t("tasks.plan.notice.text")}
        </Notice>
      ) : null}

      <TaskFilters view={view} />

      <Tasks
        view={view}
        tasks={list.data.results}
        count={list.data.count}
        wedding={wedding.id}
        canWrite={canWrite}
        isCouple={isCouple}
        firms={firms}
      />

      {context ? (
        <section id={ADD_ANCHOR} aria-labelledby="add-task-title" className="flex scroll-mt-4 flex-col gap-4">
          <h2 id="add-task-title" className="text-26">
            {t("tasks.form.addTitle")}
          </h2>
          <Card>
            <TaskForm
              mode="create"
              wedding={wedding.id}
              kinds={context.kinds}
              myTrack={context.myTrack}
              defaultHidden={context.defaultHidden}
              view={fields}
            />
          </Card>
        </section>
      ) : null}
    </div>
  );
}

/** Една задача с всичките ѝ действия — без филтри, „Моят план“ и форма за нова. */
function OneTask({
  task,
  view,
  wedding,
  note,
  warning,
  turn,
  canWrite,
  isCouple,
  unverified,
  onlyLook,
  firms,
}: {
  task: Task;
  view: TaskView;
  wedding: { id: number; title: string };
  note: string | null;
  warning: boolean;
  turn: string | undefined;
  canWrite: boolean;
  isCouple: boolean;
  unverified: boolean;
  onlyLook: boolean;
  firms: FirmData;
}) {
  return (
    <div className="flex flex-col gap-6 pb-8">
      <ScreenHead eyebrow={wedding.title}>
        <p className="max-w-lead text-16 text-muted">{t("tasks.only.lead")}</p>
        <div className="pt-1">
          <ButtonLink href={viewHref({ show: "all", list: "all", page: 1 })} prefetch={false} variant="quiet">
            {t("tasks.only.showAll")}
          </ButtonLink>
        </div>
      </ScreenHead>
      {note ? (
        <ActionNote key={turn ?? "note"} tone={warning ? "warning" : "success"} arrived={turn !== undefined}>
          {note}
        </ActionNote>
      ) : null}
      {unverified ? <Notice tone="warning">{t("tasks.unverified")}</Notice> : null}
      {onlyLook ? <Notice>{t("tasks.onlyLook")}</Notice> : null}
      {firms.inquiriesComplete ? null : <SentFailedNote retryHref={viewHref(view)} />}
      <section aria-labelledby="tasks-title">
        <h2 id="tasks-title" className="sr-only">
          {t("tasks.listTitle")}
        </h2>
        <ul className="flex flex-col gap-3">
          <TaskRow
            task={task}
            wedding={wedding.id}
            view={view}
            canWrite={canWrite}
            firm={<FirmPart task={task} view={view} data={firms} isCouple={isCouple} canWrite={canWrite} />}
          />
        </ul>
      </section>
    </div>
  );
}

function Tasks({
  view,
  tasks,
  count,
  wedding,
  canWrite,
  isCouple,
  firms,
}: {
  view: TaskView;
  tasks: Task[];
  count: number;
  wedding: number;
  canWrite: boolean;
  isCouple: boolean;
  firms: FirmData;
}) {
  if (tasks.length === 0) {
    const filtered = isFiltered(view);
    return (
      <EmptyState
        title={filtered ? t("tasks.empty.filteredTitle") : t("tasks.empty.title")}
        action={
          filtered ? (
            <ButtonLink href={viewHref({ show: "all", list: "all", page: 1 })} prefetch={false} variant="quiet">
              {t("tasks.empty.showAll")}
            </ButtonLink>
          ) : null
        }
      >
        {filtered ? t("tasks.empty.filteredText") : t("tasks.empty.text")}
      </EmptyState>
    );
  }
  return (
    <section aria-labelledby="tasks-title" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 id="tasks-title" className="text-26">
          {t("tasks.listTitle")}
        </h2>
        <p className="text-14 text-muted">{tn("tasks.count", count)}</p>
      </div>
      <ul className="flex flex-col gap-3">
        {tasks.map((task) => (
          <TaskRow
            key={task.id}
            task={task}
            wedding={wedding}
            view={view}
            canWrite={canWrite}
            firm={<FirmPart task={task} view={view} data={firms} isCouple={isCouple} canWrite={canWrite} />}
          />
        ))}
      </ul>
      <Pagination page={view.page} totalPages={pageCount(count, PAGE_SIZE)} hrefFor={(page) => viewHref({ ...view, page })} />
    </section>
  );
}
