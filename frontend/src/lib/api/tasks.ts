import "server-only";

import { api } from "./client";
import type { ApiResult } from "./core";
import type { IsoDate, IsoDateTime, Money, Paginated, WeddingBudget } from "./types";

// Задачите на сватбата (модул MG; backend/apps/weddings/task_views.py). Един списък за сватбата;
// скрит ред на единия от двамата е 404 за всеки друг и не влиза в бройките. Всичко тук е лично и
// не се пази: всяка заявка носи ключа на човека.

export type TaskTrack = "bride" | "groom" | "both";
export type TaskStatus = "todo" | "doing" | "waiting" | "done" | "skipped";

/** Кой е добавил реда: "couple" (на ръка), "ready_set" (готов набор) или съкращението на модул. */
export const ORIGIN_COUPLE = "couple";

/** Полетата на задачата, които екраните четат (сървърът праща и други). */
export interface Task {
  id: number;
  title: string;
  notes: string;
  track: TaskTrack;
  origin: string;
  /** Ключ на вида фирма или "". */
  category: string;
  due_date: IsoDate | null;
  /** Срокът е сметнат от сватба, за която е известен само месецът. */
  date_is_approximate: boolean;
  status: TaskStatus;
  /** Скрита от другия от двойката („изненада“). */
  is_private: boolean;
  completed_at: IsoDateTime | null;
  /** Само в отговора на промяна, с която задачата е отворена наново: разходът ѝ остава. */
  budget_row_kept?: boolean;
  /** Избраната фирма от сайта (номерът ѝ); цената ѝ не е тук, а в реда на разходите. */
  business?: number | null;
  /** Избраната фирма, вписана на ръка. */
  outside_firm?: OutsideFirm | null;
  /** С какво да се търси фирма за задачата; null — задачата не води към търсачката. */
  search?: { city: string | null; category: string; date: IsoDate | null } | null;
  search_unavailable?: "no_kind" | "kind_closed" | null;
}

/** Фирма, вписана от двойката: към нея сайтът не праща нищо. */
export interface OutsideFirm {
  id: number;
  name: string;
  category: string;
  city: string;
  phone: string;
  website: string;
  note: string;
}

/** Отсяването на сървъра; непозната стойност е грешка, затова се пращат само тези. */
export interface TaskQuery {
  track?: TaskTrack;
  status?: TaskStatus;
  overdue?: "1";
  week?: "1";
  page?: number;
}

export interface TaskInput {
  title?: string;
  notes?: string;
  due_date?: IsoDate | null;
  category?: string;
  track?: TaskTrack;
  is_private?: boolean;
  status?: TaskStatus;
}

export interface TrackState {
  /** Личният списък на този човек; null — не е пуснал своя. */
  my_track: "bride" | "groom" | null;
  /** Изборът му „скрито по подразбиране“; null без личен списък. */
  default_private: boolean | null;
  /** Влиза ли и другият от двойката със свой профил. */
  two_logins: boolean;
  /** Кога се е отворила общата част; null — още не е. */
  common_opened_at: IsoDateTime | null;
  /** Кога се отваря сама, ако вторият не започне; null — не чака по време. */
  common_opens_at: IsoDateTime | null;
  /** Кои лични списъци може да започне този човек; празно — нито един; null — сървърът не казва. */
  can_start: PersonalTrack[] | null;
  tracks: Array<{ track: PersonalTrack; ready_at: IsoDateTime | null; mine: boolean }>;
}

export type PersonalTrack = "bride" | "groom";

/** Отговорите на началните въпроси (POST …/tracks/<списък>/start/). */
export interface StartAnswers {
  /** „Скрий моя списък по начало“. */
  default_private: boolean;
  has_bridesmaids?: boolean;
  rented_dress?: boolean;
  rented_suit?: boolean;
}

const base = (wedding: number) => `/api/weddings/${encodeURIComponent(String(wedding))}`;
const one = (wedding: number, task: number) => `${base(wedding)}/tasks/${encodeURIComponent(String(task))}/`;

/** GET …/tasks/ — по 20 на страница; отворените първи, после по срок. */
export function listTasks(token: string, wedding: number, query: TaskQuery = {}): Promise<ApiResult<Paginated<Task>>> {
  const { page, ...filters } = query;
  return api<Paginated<Task>>({
    path: `${base(wedding)}/tasks/`,
    token,
    query: { ...filters, page: page && page > 1 ? page : undefined },
  });
}

/** GET …/tasks/<id>/ */
export function getTask(token: string, wedding: number, task: number): Promise<ApiResult<Task>> {
  return api<Task>({ path: one(wedding, task), token });
}

/** POST …/tasks/ */
export function createTask(token: string, wedding: number, input: TaskInput): Promise<ApiResult<Task>> {
  return api<Task>({ method: "POST", path: `${base(wedding)}/tasks/`, token, body: input });
}

/** PATCH …/tasks/<id>/ — сменя само изпратените полета. */
export function updateTask(token: string, wedding: number, task: number, input: TaskInput): Promise<ApiResult<Task>> {
  return api<Task>({ method: "PATCH", path: one(wedding, task), token, body: input });
}

/** DELETE …/tasks/<id>/ (204). */
export function deleteTask(token: string, wedding: number, task: number): Promise<ApiResult<null>> {
  return api<null>({ method: "DELETE", path: one(wedding, task), token });
}

/**
 * Сайтът може да тръгне преди сървъра. По-стар отговор няма `can_start` и `common_opens_at`:
 * стават null, за да не падне страницата.
 */
function trackState(result: ApiResult<TrackState>): ApiResult<TrackState> {
  if (!result.ok) return result;
  const { can_start = null, common_opens_at = null } = result.data;
  return { ...result, data: { ...result.data, can_start, common_opens_at } };
}

/** GET …/tracks/ — кой личен списък е на този човек. */
export async function getTrackState(token: string, wedding: number): Promise<ApiResult<TrackState>> {
  return trackState(await api<TrackState>({ path: `${base(wedding)}/tracks/`, token }));
}

/** POST …/tracks/<списък>/start/ — пуска личния списък; не може да се върне назад. */
export async function startTrack(
  token: string,
  wedding: number,
  track: PersonalTrack,
  answers: StartAnswers,
): Promise<ApiResult<TrackState>> {
  return trackState(await api<TrackState>({ method: "POST", path: `${base(wedding)}/tracks/${track}/start/`, token, body: answers }));
}

// ——— Избраната фирма ———

/** Уговореното, по желание. Неказаното не пипа реда в разходите; due_date: null маха срока. */
export interface FirmAmounts {
  agreed?: string;
  paid?: string;
  due_date?: IsoDate | null;
}

export interface OutsideFirmInput extends FirmAmounts {
  name: string;
  city: string;
  /** Изпратеният контакт презаписва записания за същата фирма; неказаният остава. */
  phone?: string;
  website?: string;
  note?: string;
}

/** Ред в разходите (GET …/budget/ → lines). Сървърът дава само редовете, които човекът вижда. */
export interface BudgetLine {
  id: number;
  category: string;
  title: string;
  planned: Money;
  agreed: Money;
  paid: Money;
  due_date: IsoDate | null;
  task: number | null;
  /** Редът е от скрита задача на този, който гледа. */
  is_private: boolean;
}

export type WeddingBudgetWithLines = WeddingBudget & { lines?: BudgetLine[] };

export interface AgreementResult {
  task: Task;
  /** line: null и reason "venue_not_a_row" — залата и храната не са ред в разходите. */
  budget: { line: BudgetLine | null; reason: string | null };
}

/** POST …/tasks/<id>/agreed/ — избраната фирма от сайта; задачата става готова. */
export function agreeWithFirm(
  token: string,
  wedding: number,
  task: number,
  business: number,
  amounts: FirmAmounts,
): Promise<ApiResult<AgreementResult>> {
  return api<AgreementResult>({ method: "POST", path: `${one(wedding, task)}agreed/`, token, body: { business, ...amounts } });
}

/** POST …/tasks/<id>/outside-firm/ — фирма, вписана на ръка; задачата става готова. */
export function agreeWithOutsideFirm(
  token: string,
  wedding: number,
  task: number,
  input: OutsideFirmInput,
): Promise<ApiResult<AgreementResult>> {
  return api<AgreementResult>({ method: "POST", path: `${one(wedding, task)}outside-firm/`, token, body: input });
}

// ——— „Нищо не е забравено“ ———

export interface KindSummary {
  category: string;
  status: TaskStatus;
  done: number;
  total: number;
}

export interface TaskSummary {
  total: number;
  done: number;
  overdue: number;
  this_week: number;
  without_person: number;
  kinds: KindSummary[];
}

/** GET …/home/ — сборът за задачите, които този човек вижда. */
export function getTaskSummary(token: string, wedding: number): Promise<ApiResult<TaskSummary>> {
  return api<TaskSummary>({ path: `${base(wedding)}/home/`, token });
}
