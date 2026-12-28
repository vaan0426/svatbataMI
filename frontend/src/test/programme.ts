import type { Programme, ProgrammeBlock, ProgrammeEvent } from "@/lib/api/programme";

// Само за пробите: примерен отговор на GET …/programme/ в точния му вид.

export function block(id: number, title: string, start: string, ends: string, minutes: number, extra: Partial<ProgrammeBlock> = {}): ProgrammeBlock {
  return {
    id,
    event: 3,
    title,
    planned_start: `${start}:00`,
    ends_at: `${ends}:00`,
    duration_min: minutes,
    order: 0,
    is_surprise: false,
    overlaps: [],
    place_note: "",
    lead_name: "",
    lead_business: null,
    lead_outside_firm: null,
    lead: null,
    for_guests: false,
    is_fixed_time: false,
    hidden_from: "",
    ...extra,
  };
}

/** Скрит от гледащия ред — така го дава сървърът: само часовете и неутралното заглавие. */
export function surprise(id: number, start: string, ends: string, minutes: number): ProgrammeBlock {
  return block(id, "Surprise", start, ends, minutes, { is_surprise: true, for_guests: null, is_fixed_time: null });
}

export function part(id: number, blocks: ProgrammeBlock[], extra: Partial<ProgrammeEvent> = {}): ProgrammeEvent {
  return {
    id,
    kind: "venue",
    kind_label: "Restaurant",
    date: "2099-09-24",
    event_date: null,
    event_time: "19:00:00",
    place_name: "",
    address: "",
    blocks: blocks.map((item) => ({ ...item, event: id })),
    ...extra,
  };
}

export const DINNER = part(3, [
  block(31, "Вечеря", "19:00", "20:30", 90, { overlaps: [32], place_note: "Залата", lead_name: "Кумът", lead: { name: "Кумът", phone: "" } }),
  block(32, "Тост", "20:00", "20:10", 10, { overlaps: [31] }),
  block(33, "Торта", "22:00", "22:15", 15, { is_fixed_time: true }),
  block(34, "Заря", "00:30", "00:30", 0),
]);

export const PROGRAMME: Programme = { events: [DINNER] };
