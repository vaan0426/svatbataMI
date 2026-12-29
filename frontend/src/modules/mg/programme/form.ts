import { t } from "@/i18n";
import type {
  ProgrammeBlock,
  ProgrammeBlockInput,
  ProgrammeEvent,
  ProgrammeEventInput,
  ProgrammeSide,
} from "@/lib/api/programme";
import { parseIsoDate } from "@/lib/format";
import { formChecked, formText, type FormState } from "@/lib/forms";

import { duration, parseClock, shortClock } from "./clock";
import { asKind } from "./view";

// Формите на частта и на реда: четат полетата, проверяват ги със същите граници като сървъра
// (apps/weddings, WeddingEvent и ScenarioBlock) и ги превръщат в тялото на заявката.

export const PLACE_MAX = 160;
export const ADDRESS_MAX = 255;
export const TITLE_MAX = 200;
export const NOTE_MAX = 200;
export const LEAD_MAX = 160;

export type PartField = "kind" | "date" | "time" | "place_name" | "address";
export type BlockField = "title" | "from" | "to" | "place_note" | "lead_name" | "fixed" | "guests" | "hide" | "event";

export type Parsed<T> =
  | { ok: true; input: T; values: Record<string, string> }
  | { ok: false; state: FormState; values: Record<string, string> };

function outcome<T>(input: T | null, errors: Record<string, string>, values: Record<string, string>): Parsed<T> {
  if (input !== null && Object.keys(errors).length === 0) return { ok: true, input, values };
  return { ok: false, state: { ok: false, message: t("errors.checkFields"), fieldErrors: errors, values }, values };
}

/** Номер от скрито поле или списък: цяло положително число; иначе null. */
export function formId(formData: FormData, name: string): number | null {
  const raw = formText(formData, name);
  return /^[1-9]\d{0,8}$/.test(raw) ? Number(raw) : null;
}

export function parsePartForm(formData: FormData): Parsed<ProgrammeEventInput> {
  const values: Record<PartField, string> = {
    kind: formText(formData, "kind"),
    date: formText(formData, "date"),
    time: formText(formData, "time"),
    place_name: formText(formData, "place_name"),
    address: formText(formData, "address"),
  };
  const errors: Record<string, string> = {};

  const kind = asKind(values.kind);
  if (!kind) errors.kind = t("programme.fields.kind");
  if (values.date !== "" && !parseIsoDate(values.date)) errors.date = t("programme.fields.date");
  const time = values.time === "" ? null : parseClock(values.time);
  if (values.time !== "" && time === null) errors.time = t("programme.fields.time");
  if (values.place_name.length > PLACE_MAX) errors.place_name = t("programme.fields.placeTooLong");
  if (values.address.length > ADDRESS_MAX) errors.address = t("programme.fields.addressTooLong");

  const input = kind
    ? { kind, event_date: values.date || null, event_time: time, place_name: values.place_name, address: values.address }
    : null;
  return outcome(input, errors, values);
}

/** Стойностите на частта за полетата на формата. */
export function partFormValues(event: ProgrammeEvent): Record<PartField, string> {
  return {
    kind: event.kind,
    date: event.event_date ?? "",
    time: event.event_time ? shortClock(event.event_time) : "",
    place_name: event.place_name,
    address: event.address,
  };
}

/** Стойностите на реда за полетата на формата. */
export function blockFormValues(block: ProgrammeBlock): Record<BlockField, string> {
  return {
    title: block.title,
    from: shortClock(block.planned_start),
    to: block.duration_min > 0 ? shortClock(block.ends_at) : "",
    place_note: block.place_note,
    lead_name: block.lead_name,
    fixed: block.is_fixed_time ? "1" : "",
    guests: block.for_guests ? "1" : "",
    hide: block.hidden_from ? "1" : "",
    event: String(block.event),
  };
}

/**
 * Редът от формата. `current` е редът, който се променя: непипнати часове пазят точно неговото
 * времетраене (ред, преместен така, че да свършва след 05:00, не бива да се „поправя“ сам).
 * `hide_side` стои във формата само когато тя показва отметката „Изненада“.
 */
export function parseBlockForm(formData: FormData, current?: ProgrammeBlock): Parsed<ProgrammeBlockInput> {
  const values: Record<BlockField, string> = {
    title: formText(formData, "title"),
    from: formText(formData, "from"),
    to: formText(formData, "to"),
    place_note: formText(formData, "place_note"),
    lead_name: formText(formData, "lead_name"),
    fixed: formChecked(formData, "fixed") ? "1" : "",
    guests: formChecked(formData, "guests") ? "1" : "",
    hide: formChecked(formData, "hide") ? "1" : "",
    event: formText(formData, "event"),
  };
  const errors: Record<string, string> = {};

  if (values.title === "") errors.title = t("programme.fields.titleRequired");
  else if (values.title.length > TITLE_MAX) errors.title = t("programme.fields.titleTooLong");
  if (values.place_note.length > NOTE_MAX) errors.place_note = t("programme.fields.noteTooLong");
  if (values.lead_name.length > LEAD_MAX) errors.lead_name = t("programme.fields.leadTooLong");

  const from = parseClock(values.from);
  if (values.from === "") errors.from = t("programme.fields.fromRequired");
  else if (from === null) errors.from = t("programme.fields.time");
  const to = values.to === "" ? "" : parseClock(values.to);
  if (to === null) errors.to = t("programme.fields.time");

  let minutes = 0;
  if (from !== null && to) {
    const before = current ? blockFormValues(current) : null;
    const unchanged = before !== null && before.from === from && before.to === to;
    const counted = unchanged ? current!.duration_min : duration(from, to);
    if (counted === null) errors.to = t("programme.fields.endBeforeStart");
    else minutes = counted;
  }

  const side = formText(formData, "hide_side");
  const hideSide: ProgrammeSide | null = side === "bride" || side === "groom" ? side : null;
  const input: ProgrammeBlockInput | null =
    from === null
      ? null
      : {
          title: values.title,
          planned_start: from,
          duration_min: minutes,
          place_note: values.place_note,
          lead_name: values.lead_name,
          is_fixed_time: values.fixed === "1",
          for_guests: values.guests === "1",
          ...(hideSide ? { hidden_from: values.hide === "1" ? hideSide : "" } : {}),
        };
  return outcome(input, errors, values);
}
