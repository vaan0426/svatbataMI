import "server-only";

import { api } from "./client";
import type { ApiResult } from "./core";
import type { IsoDate, IsoDateTime, Paginated } from "./types";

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
  tracks: Array<{ track: "bride" | "groom"; ready_at: IsoDateTime | null; mine: boolean }>;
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

/** GET …/tracks/ — кой личен списък е на този човек. */
export function getTrackState(token: string, wedding: number): Promise<ApiResult<TrackState>> {
  return api<TrackState>({ path: `${base(wedding)}/tracks/`, token });
}
