import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { t, tn } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { getCategories, getTask, getTrackState, listTasks } from "@/lib/api";
import { ORIGIN_COUPLE, type Task, type TrackState } from "@/lib/api/tasks";
import { categoryLabel, isCategoryKey, openCategories } from "@/lib/categories";
import { routes } from "@/lib/routes";
import { ButtonLink, Card, EmptyState, ErrorState, Icon, Notice, PAGE_SIZE, Pagination, pageCount, type SelectOption } from "@/ui";

import { findTaskWedding } from "./access";
import { ActionNote } from "./ActionNote";
import { DeleteTask } from "./DeleteTask";
import { taskFormValues } from "./form";
import { TaskFilters } from "./TaskFilters";
import { TaskForm } from "./TaskForm";
import { TaskRow } from "./TaskRow";
import { isFiltered, readStep, readView, viewFields, viewHref, viewQuery, type Query, type TaskView } from "./view";

// „Задачи“ (модул MG): един списък за сватбата, в реда, в който го дава сървърът.
// Пробният профил и помощник без право за промяна виждат списъка без форми. Промяната и
// триенето на своя задача са отделни стъпки на същия адрес (?promyana=…, ?iztrivane=…).
//
// Тук по-късно идват началните въпроси и личният план (над списъка), а изборът на фирма за
// задача и „Нищо не е забравено“ — в реда на задачата и под списъка.

/** Мястото на формата за нова задача в страницата. */
const ADD_ANCHOR = "nova-zadacha";

function Head({ back, backLabel, eyebrow, title, children }: {
  back: string;
  backLabel: string;
  eyebrow?: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <header className="motion-rise flex min-w-0 flex-col gap-2">
      <Link href={back} prefetch={false} className="inline-flex min-h-11 items-center gap-1.5 self-start font-bold underline">
        <Icon name="back" className="size-[18px]" />
        {backLabel}
      </Link>
      {eyebrow ? (
        <p className="text-13 font-bold uppercase tracking-[0.12em] text-main [overflow-wrap:anywhere]">{eyebrow}</p>
      ) : null}
      <h1 className="text-26 sm:text-34">{title}</h1>
      {children}
    </header>
  );
}

function ScreenHead({ eyebrow, children }: { eyebrow?: string; children?: ReactNode }) {
  return (
    <Head back={routes.myWedding} backLabel={t("tasks.back")} eyebrow={eyebrow} title={t("nav.pages.tasks")}>
      {children}
    </Head>
  );
}

/** Видовете фирми, които сайтът показва днес; вече избраният вид на задачата остава в списъка. */
async function kindOptions(current = ""): Promise<SelectOption[]> {
  const result = await getCategories();
  const keys = result.ok
    ? result.data.filter((option) => option.is_open && isCategoryKey(option.value)).map((option) => option.value)
    : openCategories().map((category) => category.key as string);
  if (current && !keys.includes(current)) keys.push(current);
  return keys.map((key) => ({ value: key, label: categoryLabel(key) }));
}

interface FormContext {
  kinds: SelectOption[];
  tracks: TrackState | null;
  myTrack: TrackState["my_track"];
  defaultHidden: boolean;
}

/**
 * Какво трябва на формата: видовете фирми и личните списъци — кой е на човека и кой е зает.
 * Пита се за всеки, който може да пише: и кумът не мести задача от зает личен списък.
 */
async function formContext(token: string, wedding: number, category = ""): Promise<FormContext> {
  const [kinds, tracks] = await Promise.all([kindOptions(category), getTrackState(token, wedding)]);
  const state = tracks.ok ? tracks.data : null;
  return {
    kinds,
    tracks: state,
    myTrack: state?.my_track ?? null,
    defaultHidden: state?.default_private === true,
  };
}

/**
 * Защо списъкът на задачата не се сменя от тук (иначе undefined). Чуждият зает личен списък мести
 * само собственикът му; а ако личните списъци не се прочетат, скрит ред не бива да стане видим.
 */
function keptList(task: Task, context: FormContext): "bride" | "groom" | "other" | undefined {
  if (task.track === "both") return undefined;
  if (!context.tracks) return "other";
  if (task.track === context.myTrack) return undefined;
  const taken = context.tracks?.tracks.some((row) => row.track === task.track && row.ready_at !== null);
  return taken ? task.track : undefined;
}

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
  const view = readView(query);
  if (found.status === "none") return <NoWedding />;
  if (found.status === "failed") {
    return (
      <div className="flex flex-col gap-6 pb-8">
        <ScreenHead />
        <ErrorState retryHref={viewHref(view)}>{found.message}</ErrorState>
      </div>
    );
  }

  const { session, token, wedding, canRead, canWrite, unverified } = found;
  if (!canRead) {
    return (
      <div className="flex flex-col gap-6 pb-8">
        <ScreenHead eyebrow={wedding.title} />
        <Notice>{t("tasks.noAccess")}</Notice>
      </div>
    );
  }

  const step = readStep(query);
  const here = viewHref(view);
  const fields = viewFields(view);
  let missing = false;

  // Стъпките за запис: само за своя задача и само за човек, който може да пише. Всичко друго —
  // чужда, скрита, готова от набор или изтрита задача — показва самия списък.
  const wanted = canWrite ? (step.remove ?? step.edit) : null;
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
  const context = canWrite ? await formContext(token, wedding.id) : null;
  const note = missing ? t("tasks.done.missing") : step.note;

  return (
    <div className="flex flex-col gap-8 pb-8">
      <ScreenHead eyebrow={wedding.title}>
        <p className="max-w-lead text-16 text-muted">{t("tasks.lead")}</p>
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

      <TaskFilters view={view} />

      <Tasks view={view} tasks={list.data.results} count={list.data.count} wedding={wedding.id} canWrite={canWrite} />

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

function Tasks({
  view,
  tasks,
  count,
  wedding,
  canWrite,
}: {
  view: TaskView;
  tasks: Task[];
  count: number;
  wedding: number;
  canWrite: boolean;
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
          <TaskRow key={task.id} task={task} wedding={wedding} view={view} canWrite={canWrite} />
        ))}
      </ul>
      <Pagination page={view.page} totalPages={pageCount(count, PAGE_SIZE)} hrefFor={(page) => viewHref({ ...view, page })} />
    </section>
  );
}
