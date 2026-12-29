import "server-only";

import { api } from "./client";
import type { IsoDate, Wedding } from "./types";

// Програмата на деня (модул MG; backend/apps/weddings/programme_views.py). Всичко е под сватбата и
// иска ключа на човека — отговорите са лични и никога не се пазят. Гледа всеки с достъп до задачите,
// променят само двамата от двойката; кой какво вижда от скрит ред, решава сървърът.

export type ProgrammeKind = "pickup" | "civil" | "church" | "offsite" | "photos" | "venue" | "other";

/** Единият от двамата: чий е личният списък и от кого е скрит ред. */
export type ProgrammeSide = "bride" | "groom";

export interface ProgrammeBlock {
  id: number;
  /** Номерът на частта от деня. */
  event: number;
  /** За скрит ред — „Изненада“. */
  title: string;
  /** „HH:MM:SS“; часовете преди 05:00 са след полунощ на същата вечер. */
  planned_start: string;
  ends_at: string;
  duration_min: number;
  order: number;
  /** Редът е скрит от този, който пита: от него има само часовете. */
  is_surprise: boolean;
  /** Номерата на редовете от същата част, които текат по същото време. */
  overlaps: number[];
  place_note: string;
  lead_name: string;
  lead_business: number | null;
  lead_outside_firm: number | null;
  lead: { name: string; phone: string } | null;
  for_guests: boolean | null;
  is_fixed_time: boolean | null;
  hidden_from: ProgrammeSide | "";
}

export interface ProgrammeEvent {
  id: number;
  kind: ProgrammeKind;
  kind_label: string;
  /** Денят на частта: своят или на сватбата; null — денят още не се знае. */
  date: IsoDate | null;
  /** Само своят ден на частта; null — в деня на сватбата. */
  event_date: IsoDate | null;
  event_time: string | null;
  place_name: string;
  address: string;
  /** По часове, в деня от 05:00 до 05:00. */
  blocks: ProgrammeBlock[];
}

export interface Programme {
  events: ProgrammeEvent[];
}

export interface ProgrammeEventInput {
  kind: ProgrammeKind;
  event_date: IsoDate | null;
  event_time: string | null;
  place_name: string;
  address: string;
}

export interface ProgrammeBlockInput {
  event?: number;
  title: string;
  planned_start: string;
  duration_min: number;
  place_note: string;
  lead_name: string;
  is_fixed_time: boolean;
  /** Влиза ли редът в листа за гостите. */
  for_guests: boolean;
  /** Не се праща, когато формата не показва отметката „Изненада“. */
  hidden_from?: ProgrammeSide | "";
}

/** Редът отива точно преди или точно след друг ред; останалите пазят часовете си. */
export type ProgrammeMove = { before: number } | { after: number };

/** От GET …/tracks/: кой от двамата е този човек и влиза ли другият със свой профил. */
export interface ProgrammeViewerTrack {
  my_track: ProgrammeSide | null;
  two_logins: boolean;
}

/** Листът за печат: за двойката или за гостите. */
export type ProgrammePrintVersion = "couple" | "guests";

/** Ред от листа за печат. В листа за гости сървърът не праща `lead` и `is_surprise`. */
export interface ProgrammePrintRow {
  title: string;
  planned_start: string;
  ends_at: string;
  duration_min: number;
  place_note: string;
  lead?: { name: string; phone: string } | null;
  is_surprise?: boolean;
}

export interface ProgrammePrintEvent {
  kind: ProgrammeKind;
  kind_label: string;
  date: IsoDate | null;
  event_time: string | null;
  place_name: string;
  address: string;
  blocks: ProgrammePrintRow[];
}

export interface ProgrammePrint {
  for: ProgrammePrintVersion;
  /** Името на сватбата. */
  title: string;
  /** null — денят не се знае точно. */
  date: IsoDate | null;
  events: ProgrammePrintEvent[];
}

/** Сватбата казва и дали се знае само месецът (date_month_only). */
export type ProgrammeWedding = Wedding & { date_month_only?: boolean };

const base = (wedding: number) => `/api/weddings/${encodeURIComponent(String(wedding))}`;
const programme = (wedding: number) => `${base(wedding)}/programme/`;
const id = (value: number) => encodeURIComponent(String(value));

export function getProgramme(token: string, wedding: number) {
  return api<Programme>({ path: programme(wedding), token });
}

export function getProgrammePrint(token: string, wedding: number, version: ProgrammePrintVersion) {
  // „for“ отива в `query`: в самия път наклонената черта накрая би се залепила за стойността.
  const query = version === "guests" ? { for: "guests" } : undefined;
  return api<ProgrammePrint>({ path: `${programme(wedding)}print/`, token, query });
}

export function getProgrammeViewerTrack(token: string, wedding: number) {
  return api<ProgrammeViewerTrack>({ path: `${base(wedding)}/tracks/`, token });
}

export function createProgrammeEvent(token: string, wedding: number, input: ProgrammeEventInput) {
  return api<ProgrammeEvent>({ method: "POST", path: `${programme(wedding)}events/`, token, body: input });
}

export function updateProgrammeEvent(token: string, wedding: number, event: number, input: ProgrammeEventInput) {
  return api<ProgrammeEvent>({ method: "PATCH", path: `${programme(wedding)}events/${id(event)}/`, token, body: input });
}

export function deleteProgrammeEvent(token: string, wedding: number, event: number) {
  return api<null>({ method: "DELETE", path: `${programme(wedding)}events/${id(event)}/`, token });
}

export function createProgrammeBlock(token: string, wedding: number, input: ProgrammeBlockInput) {
  return api<ProgrammeBlock>({ method: "POST", path: `${programme(wedding)}blocks/`, token, body: input });
}

export function updateProgrammeBlock(token: string, wedding: number, block: number, input: ProgrammeBlockInput) {
  return api<ProgrammeBlock>({ method: "PATCH", path: `${programme(wedding)}blocks/${id(block)}/`, token, body: input });
}

export function deleteProgrammeBlock(token: string, wedding: number, block: number) {
  return api<null>({ method: "DELETE", path: `${programme(wedding)}blocks/${id(block)}/`, token });
}

export function moveProgrammeBlock(token: string, wedding: number, block: number, move: ProgrammeMove) {
  return api<ProgrammeBlock>({ method: "POST", path: `${programme(wedding)}blocks/${id(block)}/move/`, token, body: move });
}
