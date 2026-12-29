import "server-only";

import { api } from "./client";
import type { ApiResult } from "./core";
import type { IsoDate, IsoDateTime, Money, Paginated, WeddingBudget } from "./types";

// Сделките и вноските (модул BE; backend/apps/deals). Всичко е лично: иска ключа на влезлия и
// не се пази. Сделка оттук не се прави — прави я само приетата оферта. Парите само се
// „отбелязват“ от двете страни; сайтът не ги вижда.

export type DealStage = "agreed" | "cancelled";
export type DealSide = "couple" | "firm";
export type InstalmentKind = "deposit" | "rest";

/** Заключеният текст на една версия — точно каквото пази сървърът (services.snapshot_of). */
export interface DealTerms {
  offer: {
    included: string;
    final_price: Money;
    deposit_amount: Money;
    currency: string;
    performance_date: IsoDate;
    cancellation_terms: string;
  };
  seller: {
    name: string;
    /** Ключ на вида: "venue", "photo" … */
    kind: string;
    city: string;
    address: string;
    phone: string;
    website: string;
  };
}

export interface DealVersion {
  number: number;
  terms: DealTerms;
  /** Отпечатъкът на текста (SHA-256). */
  hash: string;
  terms_version: number;
  accepted_at: IsoDateTime;
}

export interface DealMark {
  id: number;
  amount: Money;
  currency: string;
  moved_on: IsoDate;
  note: string;
  state: "one_side" | "both_sides";
  couple_marked_at: IsoDateTime | null;
  firm_marked_at: IsoDateTime | null;
}

export interface DealInstalment {
  id: number;
  kind: InstalmentKind;
  amount: Money;
  currency: string;
  due_date: IsoDate | null;
  marked_by_one: Money;
  marked_by_both: Money;
  left: Money;
  marks: DealMark[];
}

export interface DealCancellation {
  side: DealSide;
  reason: string;
  at: IsoDateTime;
}

/** Общото в редовете на двата списъка (на двойката и на фирмата). */
export interface DealRow {
  id: number;
  category: string;
  stage: DealStage;
  created_at: IsoDateTime;
  version_number: number;
  final_price: Money;
  currency: string;
  performance_date: IsoDate;
}

/** Картонът добавя към реда действащата версия, по-ранните, вноските и отмяната. */
export interface DealDetail {
  version: DealVersion;
  /** Най-новата е първа. */
  earlier_versions: DealVersion[];
  instalments: DealInstalment[];
  cancellation: DealCancellation | null;
}

export interface CoupleDealRow extends DealRow {
  business: { id: number; name: string };
  inquiry: number | null;
  /** The firm's part of that inquiry. An older server does not send it. */
  inquiry_recipient?: number | null;
  /** Сделката е от скрития списък на гледащия: другият от двойката не я вижда. */
  hidden_from_partner?: boolean;
}

export type CoupleDeal = CoupleDealRow & DealDetail;

/** Ключът deals в сметката на сватбата: сборовете по сделките, които гледащият вижда. */
export interface DealTotals {
  agreed: Money;
  marked_by_both: Money;
  /** The earliest day with something not marked and all that is not marked for it. */
  next_due: { date: IsoDate; amount: Money } | null;
}

export interface FirmDealRow extends DealRow {
  /** Номерът на реда на фирмата в запитванията ѝ; null — запитването вече го няма. */
  inquiry: number | null;
  /** Денят и градът от запитването — друго за двойката фирмата не получава. */
  event_date: IsoDate | null;
  city: { slug: string; name: string } | null;
  /** Колко отметки на двойката чакат фирмата; по-стар сървър не го праща. */
  waiting_marks?: number;
}

export type FirmDeal = FirmDealRow & DealDetail;

export interface DealMarkInput {
  amount: Money;
  moved_on: IsoDate;
  note?: string;
}

/** Колко страници по 20 най-много се четат: двойка с повече сделки не се очаква. */
const MAX_PAGES = 10;

const coupleDeals = (wedding: number) => `/api/weddings/${wedding}/deals/`;
const coupleDeal = (wedding: number, deal: number) => `${coupleDeals(wedding)}${deal}/`;
const coupleMarks = (wedding: number, deal: number, instalment: number) =>
  `${coupleDeal(wedding, deal)}instalments/${instalment}/marks/`;

/** GET /api/weddings/<id>/deals/ — всичките страници, в реда на сървъра. */
export async function listCoupleDeals(token: string, wedding: number): Promise<ApiResult<CoupleDealRow[]>> {
  const rows: CoupleDealRow[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const result = await api<Paginated<CoupleDealRow>>({
      path: coupleDeals(wedding),
      query: page > 1 ? { page } : undefined,
      token,
    });
    if (!result.ok) return result;
    rows.push(...result.data.results);
    if (!result.data.next) break;
  }
  return { ok: true, data: rows };
}

/** GET …/deals/<id>/ — картонът; чужда и скрита от другия сделка е 404. */
export function getCoupleDeal(token: string, wedding: number, deal: number): Promise<ApiResult<CoupleDeal>> {
  return api<CoupleDeal>({ path: coupleDeal(wedding, deal), token });
}

/** GET /api/weddings/<id>/budget/ — тук се четат само ключът deals и валутата. */
export function getDealTotals(
  token: string,
  wedding: number,
): Promise<ApiResult<WeddingBudget & { deals?: DealTotals }>> {
  return api<WeddingBudget & { deals?: DealTotals }>({ path: `/api/weddings/${wedding}/budget/`, token });
}

/** POST …/cancel/ — отмяна с писмена причина. */
export function cancelCoupleDeal(
  token: string,
  wedding: number,
  deal: number,
  reason: string,
): Promise<ApiResult<CoupleDeal>> {
  return api<CoupleDeal>({ method: "POST", path: `${coupleDeal(wedding, deal)}cancel/`, token, body: { reason } });
}

/** POST …/instalments/<id>/marks/ — двойката отбелязва сума по вноска. */
export function markCoupleSum(
  token: string,
  wedding: number,
  deal: number,
  instalment: number,
  input: DealMarkInput,
): Promise<ApiResult<CoupleDeal>> {
  return api<CoupleDeal>({ method: "POST", path: coupleMarks(wedding, deal, instalment), token, body: input });
}

/** POST …/marks/<id>/confirm/ — потвърждава отметката на фирмата. */
export function confirmCoupleMark(
  token: string,
  wedding: number,
  deal: number,
  instalment: number,
  mark: number,
): Promise<ApiResult<CoupleDeal>> {
  return api<CoupleDeal>({ method: "POST", path: `${coupleMarks(wedding, deal, instalment)}${mark}/confirm/`, token });
}

/** DELETE …/marks/<id>/ — връща своя, още непотвърдена отметка. */
export function takeBackCoupleMark(
  token: string,
  wedding: number,
  deal: number,
  instalment: number,
  mark: number,
): Promise<ApiResult<null>> {
  return api<null>({ method: "DELETE", path: `${coupleMarks(wedding, deal, instalment)}${mark}/`, token });
}

// ——— Страната на фирмата: /api/businesses/<фирма>/deals/ ———

const firmDeals = (firm: number) => `/api/businesses/${firm}/deals/`;
const firmDeal = (firm: number, deal: number) => `${firmDeals(firm)}${deal}/`;
const firmMarks = (firm: number, deal: number, instalment: number) =>
  `${firmDeal(firm, deal)}instalments/${instalment}/marks/`;

/** GET /api/businesses/<id>/deals/ — една страница (по 20), в реда на сървъра. */
export function listFirmDeals(token: string, firm: number, page = 1): Promise<ApiResult<Paginated<FirmDealRow>>> {
  return api<Paginated<FirmDealRow>>({ path: firmDeals(firm), query: page > 1 ? { page } : undefined, token });
}

/** GET …/deals/<id>/ — картонът; чужда и липсваща сделка са 404. */
export function getFirmDeal(token: string, firm: number, deal: number): Promise<ApiResult<FirmDeal>> {
  return api<FirmDeal>({ path: firmDeal(firm, deal), token });
}

/** POST …/cancel/ — отмяна с писмена причина. */
export function cancelFirmDeal(
  token: string,
  firm: number,
  deal: number,
  reason: string,
): Promise<ApiResult<FirmDeal>> {
  return api<FirmDeal>({ method: "POST", path: `${firmDeal(firm, deal)}cancel/`, token, body: { reason } });
}

/** POST …/instalments/<id>/marks/ — фирмата отбелязва сума по вноска. */
export function markFirmSum(
  token: string,
  firm: number,
  deal: number,
  instalment: number,
  input: DealMarkInput,
): Promise<ApiResult<FirmDeal>> {
  return api<FirmDeal>({ method: "POST", path: firmMarks(firm, deal, instalment), token, body: input });
}

/** POST …/marks/<id>/confirm/ — потвърждава отметката на двойката. */
export function confirmFirmMark(
  token: string,
  firm: number,
  deal: number,
  instalment: number,
  mark: number,
): Promise<ApiResult<FirmDeal>> {
  return api<FirmDeal>({ method: "POST", path: `${firmMarks(firm, deal, instalment)}${mark}/confirm/`, token });
}

/** DELETE …/marks/<id>/ — връща своя, още непотвърдена отметка. */
export function takeBackFirmMark(
  token: string,
  firm: number,
  deal: number,
  instalment: number,
  mark: number,
): Promise<ApiResult<null>> {
  return api<null>({ method: "DELETE", path: `${firmMarks(firm, deal, instalment)}${mark}/`, token });
}
