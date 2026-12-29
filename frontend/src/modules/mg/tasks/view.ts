import { t, type MessageKey } from "@/i18n";
import type { PersonalTrack, Task, TaskQuery, TaskStatus } from "@/lib/api/tasks";
import { todayIso } from "@/lib/format";
import {
  DELETE_STEP_PARAM,
  DONE_PARAM,
  EDIT_STEP_PARAM,
  TASKS_CHOOSE_PARAM,
  TASKS_FIRM_PARAM,
  TASKS_LIST_PARAM,
  TASKS_NAME_PARAM,
  TASKS_ONLY_PARAM,
  TASKS_PLAN_PARAM,
  TASKS_SHOW_PARAM,
  TASKS_TURN_PARAM,
  TASKS_TYPE_PARAM,
  tasksHref,
  type TasksHrefOptions,
} from "@/lib/routes";

// Какво показва екранът „Задачи“: филтрите, страницата и стъпката — всичко идва от адреса.
// Непозната стойност в адреса не се праща на сървъра (там тя е грешка), а значи „всички“.

export type ShowFilter = "all" | "week" | "overdue" | "done";
export type ListFilter = "all" | "both" | "bride" | "groom";

export interface TaskView {
  show: ShowFilter;
  list: ListFilter;
  page: number;
  /** Частта „Моят план“: само моят списък, без филтри. */
  mine?: true;
  /** Показва се само тази задача — без филтри, страници и „Моят план“. */
  only?: number;
}

/** Стойността на ?plan= за моя списък и тези за началните въпроси. */
export const PLAN_VIEW = "moy";
export const START_SLUGS: Record<PersonalTrack, string> = { bride: "bulka", groom: "mladozhenets" };

function startOf(raw: string): PersonalTrack | null {
  return (Object.keys(START_SLUGS) as PersonalTrack[]).find((track) => START_SLUGS[track] === raw) ?? null;
}

/** Филтър -> стойността му в адреса на сайта. */
export const SHOW_SLUGS: Record<ShowFilter, string | null> = {
  all: null,
  week: "sedmitsa",
  overdue: "prosrocheni",
  done: "gotovi",
};

export const LIST_SLUGS: Record<ListFilter, string | null> = {
  all: null,
  both: "obshti",
  bride: "bulka",
  groom: "mladozhenets",
};

const SHOW_QUERIES: Record<ShowFilter, TaskQuery> = {
  all: {},
  week: { week: "1" },
  overdue: { overdue: "1" },
  done: { status: "done" },
};

export type Query = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

const taskId = (raw: string): number | null => (/^\d{1,12}$/.test(raw) && Number(raw) > 0 ? Number(raw) : null);

function bySlug<K extends string>(slugs: Record<K, string | null>, raw: string): K | "all" {
  const found = (Object.keys(slugs) as K[]).find((key) => slugs[key] === raw);
  return found ?? "all";
}

export function readView(query: Query): TaskView {
  const only = taskId(first(query[TASKS_ONLY_PARAM]));
  if (only !== null) return { show: "all", list: "all", page: 1, only };
  const raw = first(query.page);
  const page = /^\d{1,4}$/.test(raw) ? Math.max(1, Number(raw)) : 1;
  const plan = first(query[TASKS_PLAN_PARAM]);
  if (plan === PLAN_VIEW || startOf(plan)) return { show: "all", list: "all", page, mine: true };
  return {
    show: bySlug(SHOW_SLUGS, first(query[TASKS_SHOW_PARAM])),
    list: bySlug(LIST_SLUGS, first(query[TASKS_LIST_PARAM])),
    page,
  };
}

/** Същият изглед от скритите полета на форма — адресът за връщане се сглобява, не се приема готов. */
export function viewFromForm(formData: FormData): TaskView {
  const query: Query = {};
  for (const name of [TASKS_ONLY_PARAM, TASKS_PLAN_PARAM, TASKS_SHOW_PARAM, TASKS_LIST_PARAM, "page"]) {
    const value = formData.get(name);
    if (typeof value === "string") query[name] = value;
  }
  return readView(query);
}

/** Скритите полета, с които формите помнят изгледа. */
export function viewFields(view: TaskView): Record<string, string> {
  const fields: Record<string, string> = {};
  const show = SHOW_SLUGS[view.show];
  const list = LIST_SLUGS[view.list];
  if (view.only) fields[TASKS_ONLY_PARAM] = String(view.only);
  if (view.mine) fields[TASKS_PLAN_PARAM] = PLAN_VIEW;
  if (show) fields[TASKS_SHOW_PARAM] = show;
  if (list) fields[TASKS_LIST_PARAM] = list;
  if (view.page > 1) fields.page = String(view.page);
  return fields;
}

type StepExtra = Pick<TasksHrefOptions, "edit" | "remove" | "done" | "turn" | "choose" | "typeIn" | "firm" | "name">;

export function viewHref(view: TaskView, extra: StepExtra = {}): string {
  const plan = view.mine ? PLAN_VIEW : undefined;
  const { only } = view;
  return tasksHref({ show: SHOW_SLUGS[view.show], list: LIST_SLUGS[view.list], page: view.page, plan, only, ...extra });
}

/** Параметрите за GET …/tasks/. */
export function viewQuery(view: TaskView): TaskQuery {
  return {
    ...SHOW_QUERIES[view.show],
    ...(view.list === "all" ? {} : { track: view.list }),
    page: view.page,
  };
}

export const isFiltered = (view: TaskView): boolean => view.show !== "all" || view.list !== "all";

/** Кодовете на бележката „готово“ в адреса. В адреса няма заглавие на задача — то може да е изненада. */
export const DONE = {
  done: "gotova",
  skipped: "propusnata",
  reopened: "varnata",
  reopenedKeptCost: "varnata-s-razhod",
  saved: "zapisana",
  deleted: "iztrita",
  missing: "lipsva",
  started: "zapochnat",
  chosen: "izbrana",
  chosenVenue: "izbrana-zala",
  typed: "vpisana",
  typedVenue: "vpisana-zala",
} as const;

const DONE_TEXTS: Record<string, MessageKey> = {
  [DONE.done]: "tasks.done.done",
  [DONE.skipped]: "tasks.done.skipped",
  [DONE.reopened]: "tasks.done.reopened",
  [DONE.reopenedKeptCost]: "tasks.done.reopenedKeptCost",
  [DONE.saved]: "tasks.done.saved",
  [DONE.deleted]: "tasks.done.deleted",
  [DONE.missing]: "tasks.done.missing",
  [DONE.started]: "tasks.plan.done.started",
  [DONE.chosen]: "tasks.firm.done.chosen",
  [DONE.chosenVenue]: "tasks.firm.done.chosenVenue",
  [DONE.typed]: "tasks.firm.done.typed",
  [DONE.typedVenue]: "tasks.firm.done.typedVenue",
};

/** В „Моят план“ няма филтър „Готови“, затова тези бележки казват друго. */
const PLAN_DONE_TEXTS: Record<string, MessageKey> = {
  [DONE.done]: "tasks.plan.done.done",
  [DONE.skipped]: "tasks.plan.done.skipped",
  [DONE.chosen]: "tasks.firm.done.chosenPlan",
  [DONE.typed]: "tasks.firm.done.typedPlan",
};

export interface Step {
  /** Коя задача се променя; null — никоя. */
  edit: number | null;
  /** Коя задача чака потвърждение за триене; null — никоя. */
  remove: number | null;
  /** Бележката след готово действие; null — няма или кодът е непознат. */
  note: string | null;
  /** Кодът ѝ — за да се пренесе при ново пренасочване. */
  code: string | undefined;
  /** Кое действие я е показало; няма — бележката не идва от действие. */
  turn: string | undefined;
  /** Бележката е за задача, която вече я няма. */
  missing: boolean;
  /** За кой личен списък са началните въпроси; null — не са поискани. */
  start: PersonalTrack | null;
  /** За коя задача е „Избрахме тази“; null — никоя. */
  choose: number | null;
  /** За коя задача е „Впиши фирма“; null — никоя. */
  typeIn: number | null;
  /** Фирмата от сайта, избрана в „Избрахме тази“, преди да е записана. */
  firm: number | null;
  /** Търсеното име (до 80 знака, колкото приема търсачката). */
  name: string;
}

const NAME_QUERY_MAX = 80;

export function readStep(query: Query): Step {
  const code = first(query[DONE_PARAM]);
  const texts = readView(query).mine ? { ...DONE_TEXTS, ...PLAN_DONE_TEXTS } : DONE_TEXTS;
  const key = Object.prototype.hasOwnProperty.call(texts, code) ? texts[code] : undefined;
  const turn = first(query[TASKS_TURN_PARAM]);
  return {
    edit: taskId(first(query[EDIT_STEP_PARAM])),
    remove: taskId(first(query[DELETE_STEP_PARAM])),
    note: key ? t(key) : null,
    code: key ? code : undefined,
    turn: key && /^[0-9a-z]{1,16}$/.test(turn) ? turn : undefined,
    missing: code === DONE.missing,
    start: startOf(first(query[TASKS_PLAN_PARAM])),
    choose: taskId(first(query[TASKS_CHOOSE_PARAM])),
    typeIn: taskId(first(query[TASKS_TYPE_PARAM])),
    firm: taskId(first(query[TASKS_FIRM_PARAM])),
    name: first(query[TASKS_NAME_PARAM]).trim().slice(0, NAME_QUERY_MAX),
  };
}

export const isClosed = (status: TaskStatus): boolean => status === "done" || status === "skipped";

/** Просрочена: отворена и със срок преди днес (по часа в България, както на сървъра). */
export function isOverdue(task: Pick<Task, "status" | "due_date">, now: Date = new Date()): boolean {
  return !isClosed(task.status) && task.due_date !== null && task.due_date < todayIso(now);
}
