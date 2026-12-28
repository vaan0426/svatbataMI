import "server-only";

import { api } from "./client";
import type { ApiResult } from "./core";
import type { Money } from "./types";

// Адресите, с които ресторантът държи сам залите, подредбите и масите си и отбелязва
// градина и паркинг (модул RES; backend/apps/venues). Всичко е под фирмата и иска ключа
// на човека, който я управлява. Чужда и липсваща фирма са едно и също 404.

export type TableShape = "round" | "rect";

export interface VenueTable {
  id: number;
  layout: number;
  /** Номер или име на масата. */
  label: string;
  shape: TableShape;
  seats: number;
  x_cm: number;
  y_cm: number;
  rotation_deg: number;
  /** Масата на младоженците. */
  is_head: boolean;
}

export interface VenueLayout {
  id: number;
  hall: number;
  name: string;
  /** Сборът от местата на масите — смята го сървърът. */
  capacity: number;
  tables: VenueTable[];
}

export interface VenueHall {
  id: number;
  name: string;
  description: string;
  rental_price: Money;
  min_spend: Money | null;
  width_cm: number;
  length_cm: number;
  layouts: VenueLayout[];
}

/** GET /api/businesses/<id>/venue-facts/ — местата и куверта смята сървърът. */
export interface VenueFacts {
  seats_min: number | null;
  seats_max: number | null;
  price_per_person_from: Money | null;
  has_garden: boolean;
  has_parking: boolean;
}

export interface VenueHallInput {
  name: string;
  description?: string;
  rental_price?: Money;
  min_spend?: Money | null;
  width_cm?: number;
  length_cm?: number;
}

export interface VenueLayoutInput {
  name: string;
}

export interface VenueTableInput {
  label: string;
  seats: number;
  shape: TableShape;
  is_head: boolean;
}

/** Само отметките, които се сменят. */
export type VenueAmenitiesInput = Partial<Pick<VenueFacts, "has_garden" | "has_parking">>;

function firmPath(business: number, tail: string): string {
  return `/api/businesses/${encodeURIComponent(String(business))}/${tail}`;
}

const one = (kind: "halls" | "layouts" | "tables", id: number) => `${kind}/${encodeURIComponent(String(id))}/`;

// ——— Залите ———

/** GET …/halls/ — залите с подредбите и масите им. */
export function listVenueHalls(token: string, business: number): Promise<ApiResult<VenueHall[]>> {
  return api<VenueHall[]>({ path: firmPath(business, "halls/"), token });
}

/** GET …/halls/<id>/ */
export function getVenueHall(token: string, business: number, hall: number): Promise<ApiResult<VenueHall>> {
  return api<VenueHall>({ path: firmPath(business, one("halls", hall)), token });
}

/** POST …/halls/ */
export function createVenueHall(token: string, business: number, input: VenueHallInput): Promise<ApiResult<VenueHall>> {
  return api<VenueHall>({ method: "POST", path: firmPath(business, "halls/"), token, body: input });
}

/** PATCH …/halls/<id>/ */
export function updateVenueHall(
  token: string,
  business: number,
  hall: number,
  input: Partial<VenueHallInput>,
): Promise<ApiResult<VenueHall>> {
  return api<VenueHall>({ method: "PATCH", path: firmPath(business, one("halls", hall)), token, body: input });
}

/** DELETE …/halls/<id>/ — заедно с подредбите и масите ѝ. */
export function deleteVenueHall(token: string, business: number, hall: number): Promise<ApiResult<null>> {
  return api<null>({ method: "DELETE", path: firmPath(business, one("halls", hall)), token });
}

// ——— Подредбите ———

/** POST …/halls/<id>/layouts/ */
export function createVenueLayout(
  token: string,
  business: number,
  hall: number,
  input: VenueLayoutInput,
): Promise<ApiResult<VenueLayout>> {
  return api<VenueLayout>({ method: "POST", path: firmPath(business, `${one("halls", hall)}layouts/`), token, body: input });
}

/** PATCH …/layouts/<id>/ */
export function updateVenueLayout(
  token: string,
  business: number,
  layout: number,
  input: VenueLayoutInput,
): Promise<ApiResult<VenueLayout>> {
  return api<VenueLayout>({ method: "PATCH", path: firmPath(business, one("layouts", layout)), token, body: input });
}

/** DELETE …/layouts/<id>/ — заедно с масите ѝ. */
export function deleteVenueLayout(token: string, business: number, layout: number): Promise<ApiResult<null>> {
  return api<null>({ method: "DELETE", path: firmPath(business, one("layouts", layout)), token });
}

// ——— Масите ———

/** POST …/layouts/<id>/tables/ */
export function createVenueTable(
  token: string,
  business: number,
  layout: number,
  input: VenueTableInput,
): Promise<ApiResult<VenueTable>> {
  return api<VenueTable>({ method: "POST", path: firmPath(business, `${one("layouts", layout)}tables/`), token, body: input });
}

/** PATCH …/tables/<id>/ */
export function updateVenueTable(
  token: string,
  business: number,
  table: number,
  input: VenueTableInput,
): Promise<ApiResult<VenueTable>> {
  return api<VenueTable>({ method: "PATCH", path: firmPath(business, one("tables", table)), token, body: input });
}

/** DELETE …/tables/<id>/ */
export function deleteVenueTable(token: string, business: number, table: number): Promise<ApiResult<null>> {
  return api<null>({ method: "DELETE", path: firmPath(business, one("tables", table)), token });
}

// ——— Градина, паркинг и сметнатите факти ———

/** GET …/venue-facts/ */
export function getVenueFacts(token: string, business: number): Promise<ApiResult<VenueFacts>> {
  return api<VenueFacts>({ path: firmPath(business, "venue-facts/"), token });
}

/** PATCH …/venue-facts/ — само сменените отметки. */
export function updateVenueFacts(
  token: string,
  business: number,
  input: VenueAmenitiesInput,
): Promise<ApiResult<VenueFacts>> {
  return api<VenueFacts>({ method: "PATCH", path: firmPath(business, "venue-facts/"), token, body: input });
}
