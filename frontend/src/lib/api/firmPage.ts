import "server-only";

import { api } from "./client";
import type { ApiResult } from "./core";
import type { BusinessPackage, BusinessPhoto, IsoDate, IsoDateTime, MeBusiness, Money, PackageUnit } from "./types";

// Страницата на фирмата, както я държи собственикът (backend/apps/directory/owner_views.py):
// нова фирма, самата страница, изпращането за одобрение, услугите и заетите дни. Всичко под
// /api/businesses/<номер>/… иска ключа на човека, който управлява фирмата; чужда и липсваща
// фирма са едно и също 404. Нищо тук не се пази (заявките с ключ никога не се пазят) — бележките
// към заетите дни не стигат до никого друг.

export type FirmStatus = MeBusiness["status"];

/** Какво още липсва, за да се изпрати страницата (кодове на сървъра). */
export type MissingCode = "description" | "phone" | "address" | "price";

/** Откъде е точката: "" — още няма, по адреса, поставена на ръка, измислена (примерна фирма). */
export type PlaceSource = "" | "address" | "manual" | "sample";
export type PlaceReason = "" | "no_number";

export type ChangeState = "waiting" | "returned";

/**
 * Нови име, град или адрес на одобрена фирма, които още не са на страницата: чакат екипа или са
 * върнати. Полетата на самата страница остават тези, които двойките виждат сега.
 */
export interface PageChange {
  state: ChangeState;
  /** Кои се различават от страницата. */
  fields: ("name" | "city" | "address")[];
  /** Цялата желана тройка (и това, което не се сменя). */
  name: string;
  address: string;
  city: OwnerPage["city"];
  /** Само точка за новия адрес или град. */
  latitude: number | null;
  longitude: number | null;
  /** Сменя ли се градът или адресът — тогава точката е за тях. */
  moves_place: boolean;
  place_reason: PlaceReason;
  sent_at: IsoDateTime;
  /** Причината на екипа — само при върната. */
  decision: { reason: string; decided_at: IsoDateTime } | null;
}

export interface OwnerPage {
  id: number;
  name: string;
  category: string;
  /** Градът с центъра си: без точка картата в екрана на фирмата се отваря край него. */
  city: { slug: string; name: string; latitude: number; longitude: number };
  address: string;
  description: string;
  phone: string;
  website: string;
  currency: string;
  price_from: Money | null;
  price_to: Money | null;
  has_location: boolean;
  /** Точката на картата; без точно място и двете са null. */
  latitude: number | null;
  longitude: number | null;
  place_source: PlaceSource;
  /** Търси ли сървърът мястото по адреса — от това зависи какво пише под полето за адреса. */
  place_by_address: boolean;
  /** Защо адресът не е дал място: "no_number" — в него няма номер и не се търси; иначе "". */
  place_reason: PlaceReason;
  status: FirmStatus;
  /** Виждат ли двойките страницата сега. */
  is_listed: boolean;
  submitted_at: IsoDateTime | null;
  /** Причината на екипа — само докато страницата е върната или скрита. */
  decision: { reason: string; decided_at: IsoDateTime } | null;
  missing: string[];
  can_submit: boolean;
  can_delete: boolean;
  photos: BusinessPhoto[];
  menu_price_from: Money | null;
  is_demo: boolean;
  /** true само в отговора на запис, който е пратил промяна за преглед. */
  sent_for_check: boolean;
  /** Сървър от преди тази промяна не ги праща (докато се качва новата версия). */
  change?: PageChange | null;
  /** true само в отговора, с който чакащата или върнатата промяна е махната. */
  change_withdrawn?: boolean;
}

export interface NewFirmInput {
  name: string;
  category: string;
  city: string;
}

/** Полетата, които собственикът сменя; праща се само сменяното. */
export type OwnerPageInput = Partial<{
  name: string;
  city: string;
  address: string;
  description: string;
  phone: string;
  website: string;
  price_from: Money | null;
  price_to: Money | null;
  /** Точката: винаги двете заедно; null и двете — без точка. */
  latitude: number | null;
  longitude: number | null;
}>;

export interface OwnerPackage extends BusinessPackage {
  is_active: boolean;
  /** Само в отговора на записа, който е изтрил досегашна цена. */
  price_removed?: boolean;
}

export interface PackageInput {
  name: string;
  description: string;
  /** null — „при запитване“; тогава мярка не се праща. */
  price: Money | null;
  unit?: PackageUnit;
  is_active: boolean;
}

export interface BusyDay {
  date: IsoDate;
  note: string;
}

export interface BusyDays {
  /** Днешният ден и последният, който може да се отбележи — по часовника на фирмата. */
  today: IsoDate;
  last_day: IsoDate;
  dates: BusyDay[];
}

const firmPath = (firm: number) => `/api/businesses/${encodeURIComponent(String(firm))}`;

/** POST /api/my/businesses/ — нова фирма като чернова. */
export function createMyBusiness(token: string, input: NewFirmInput): Promise<ApiResult<OwnerPage>> {
  return api<OwnerPage>({ method: "POST", path: "/api/my/businesses/", token, body: input });
}

/** GET …/page/ */
export function getOwnerPage(token: string, firm: number): Promise<ApiResult<OwnerPage>> {
  return api<OwnerPage>({ path: `${firmPath(firm)}/page/`, token });
}

/** PATCH …/page/ — сменя само изпратените полета. */
export function updateOwnerPage(token: string, firm: number, input: OwnerPageInput): Promise<ApiResult<OwnerPage>> {
  return api<OwnerPage>({ method: "PATCH", path: `${firmPath(firm)}/page/`, token, body: input });
}

/** DELETE …/page/change/ — отказва чакащата или върнатата промяна; страницата не мърда. */
export function withdrawPageChange(token: string, firm: number): Promise<ApiResult<OwnerPage>> {
  return api<OwnerPage>({ method: "DELETE", path: `${firmPath(firm)}/page/change/`, token });
}

/** DELETE …/page/ — само чернова, която не е пращана. */
export function deleteDraftFirm(token: string, firm: number): Promise<ApiResult<null>> {
  return api<null>({ method: "DELETE", path: `${firmPath(firm)}/page/`, token });
}

/** POST …/submit/ — изпраща страницата за одобрение. */
export function submitFirm(token: string, firm: number): Promise<ApiResult<OwnerPage>> {
  return api<OwnerPage>({ method: "POST", path: `${firmPath(firm)}/submit/`, token });
}

/** GET …/packages/ — всички услуги, и скритите, по реда на фирмата. */
export function listOwnerPackages(token: string, firm: number): Promise<ApiResult<OwnerPackage[]>> {
  return api<OwnerPackage[]>({ path: `${firmPath(firm)}/packages/`, token });
}

export function createOwnerPackage(token: string, firm: number, input: PackageInput): Promise<ApiResult<OwnerPackage>> {
  return api<OwnerPackage>({ method: "POST", path: `${firmPath(firm)}/packages/`, token, body: input });
}

export function updateOwnerPackage(
  token: string,
  firm: number,
  id: number,
  input: Partial<PackageInput>,
): Promise<ApiResult<OwnerPackage>> {
  return api<OwnerPackage>({ method: "PATCH", path: `${firmPath(firm)}/packages/${id}/`, token, body: input });
}

export function deleteOwnerPackage(token: string, firm: number, id: number): Promise<ApiResult<null>> {
  return api<null>({ method: "DELETE", path: `${firmPath(firm)}/packages/${id}/`, token });
}

/** POST …/packages/<id>/move/ — разменя услугата със съседа. */
export function moveOwnerPackage(
  token: string,
  firm: number,
  id: number,
  direction: "earlier" | "later",
): Promise<ApiResult<OwnerPackage[]>> {
  return api<OwnerPackage[]>({ method: "POST", path: `${firmPath(firm)}/packages/${id}/move/`, token, body: { direction } });
}

/** GET …/busy-dates/ — без `from` и `to`: текущият месец; с `from` — до края на месеца му. */
export function listBusyDays(
  token: string,
  firm: number,
  window: { from?: IsoDate; to?: IsoDate } = {},
): Promise<ApiResult<BusyDays>> {
  return api<BusyDays>({ path: `${firmPath(firm)}/busy-dates/`, token, query: { from: window.from, to: window.to } });
}

/** POST …/busy-dates/ — ден или период; вече заетите дни остават каквито са. */
export function markBusyRange(
  token: string,
  firm: number,
  input: { date_from: IsoDate; date_to?: IsoDate; note?: string },
): Promise<ApiResult<{ added: number; already: number }>> {
  return api<{ added: number; already: number }>({ method: "POST", path: `${firmPath(firm)}/busy-dates/`, token, body: input });
}

/** PUT …/busy-dates/<ден>/ — прави деня зает; без `note` бележката остава каквато е. */
export function markBusyDay(token: string, firm: number, day: IsoDate, note?: string): Promise<ApiResult<BusyDay>> {
  return api<BusyDay>({
    method: "PUT",
    path: `${firmPath(firm)}/busy-dates/${encodeURIComponent(day)}/`,
    token,
    body: note === undefined ? {} : { note },
  });
}

/** DELETE …/busy-dates/<ден>/ — освобождава деня. */
export function freeBusyDay(token: string, firm: number, day: IsoDate): Promise<ApiResult<null>> {
  return api<null>({ method: "DELETE", path: `${firmPath(firm)}/busy-dates/${encodeURIComponent(day)}/`, token });
}
