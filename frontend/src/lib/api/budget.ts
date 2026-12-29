import "server-only";

import { api } from "./client";
import type { ApiResult } from "./core";
import type { DealTotals } from "./deals";
import type { BudgetLine } from "./tasks";
import type { IsoDate, Money, WeddingBudget } from "./types";

// Редовете в разходите (модул MG; backend/apps/budget). Четат се с GET …/budget/ (getWeddingBudget):
// там са редовете и сборовете, които този човек вижда. Тук са само трите записа. Нищо не се пази.

/** Отговорът на GET …/budget/ с редовете и сборовете по сделките. */
export type WeddingBudgetFull = WeddingBudget & { lines?: BudgetLine[]; deals?: DealTotals };

/** Ред, вписан на ръка; за ред от задача сървърът приема само planned, paid и due_date. */
export interface BudgetLineInput {
  title?: string;
  category?: string;
  planned?: Money;
  agreed?: Money;
  paid?: Money;
  due_date?: IsoDate | null;
  /** Само при добавяне (true) и за да стане скрит ред споделен (false). */
  is_private?: boolean;
}

const lines = (wedding: number) => `/api/weddings/${encodeURIComponent(String(wedding))}/budget/lines/`;
const one = (wedding: number, line: number) => `${lines(wedding)}${encodeURIComponent(String(line))}/`;

/** POST …/budget/lines/ (201). */
export function createBudgetLine(token: string, wedding: number, input: BudgetLineInput): Promise<ApiResult<BudgetLine>> {
  return api<BudgetLine>({ method: "POST", path: lines(wedding), token, body: input });
}

/** PATCH …/budget/lines/<id>/ — сменя само изпратените полета. */
export function updateBudgetLine(
  token: string,
  wedding: number,
  line: number,
  input: BudgetLineInput,
): Promise<ApiResult<BudgetLine>> {
  return api<BudgetLine>({ method: "PATCH", path: one(wedding, line), token, body: input });
}

/** DELETE …/budget/lines/<id>/ (204) — задачата, фирмата и сделките не се пипат. */
export function deleteBudgetLine(token: string, wedding: number, line: number): Promise<ApiResult<null>> {
  return api<null>({ method: "DELETE", path: one(wedding, line), token });
}
