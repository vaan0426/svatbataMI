import { t, type MessageKey } from "@/i18n";
import type { Programme, ProgrammeBlock, ProgrammeEvent, ProgrammeKind } from "@/lib/api/programme";

import { shortClock } from "./clock";

// Четене на отговора на сървъра за екрана: имената на частите, часовете на реда и съседите му.
// Редът на частите и на редовете е този от сървъра — тук нищо не се пренарежда.

const KIND_LABELS: Record<ProgrammeKind, MessageKey> = {
  pickup: "programme.kinds.pickup",
  civil: "programme.kinds.civil",
  church: "programme.kinds.church",
  offsite: "programme.kinds.offsite",
  photos: "programme.kinds.photos",
  venue: "programme.kinds.venue",
  other: "programme.kinds.other",
};

/** Видовете, в реда, в който минава денят. */
export const PROGRAMME_KINDS = Object.keys(KIND_LABELS) as ProgrammeKind[];

export function asKind(value: string): ProgrammeKind | null {
  return PROGRAMME_KINDS.find((kind) => kind === value) ?? null;
}

/** Името на вида от речника; вид, който сайтът още не познава — каквото казва сървърът. */
export function kindLabel(event: Pick<ProgrammeEvent, "kind" | "kind_label">): string {
  return asKind(event.kind) ? t(KIND_LABELS[event.kind]) : event.kind_label;
}

export function kindName(kind: ProgrammeKind): string {
  return t(KIND_LABELS[kind]);
}

/** Име в изречение: в кавички, освен ако вече носи свои. */
export function quoted(name: string): string {
  return /["„“”«»]/.test(name) ? name : t("programme.quoted", { name });
}

/** Заглавието на реда за екрана; скрит от този, който гледа — „Изненада“. */
export function blockTitle(block: Pick<ProgrammeBlock, "title" | "is_surprise">): string {
  return block.is_surprise ? t("programme.block.surprise") : block.title;
}

/** „19:00 – 20:30“; ред без времетраене е миг и има само начало. */
export function blockTime(block: Pick<ProgrammeBlock, "planned_start" | "ends_at" | "duration_min">): string {
  const start = shortClock(block.planned_start);
  return block.duration_min > 0 ? `${start} – ${shortClock(block.ends_at)}` : start;
}

/** Изречението за припокриване; null — сървърът не е отбелязал нищо. */
export function overlapText(event: ProgrammeEvent, block: ProgrammeBlock): string | null {
  const others = event.blocks.filter((other) => block.overlaps.includes(other.id));
  if (others.length === 0) return null;
  const names = others
    .map((other) => `${quoted(blockTitle(other))} (${blockTime(other)})`)
    .join(", ");
  return t(others.length === 1 ? "programme.block.overlap" : "programme.block.overlapMany", { names });
}

/** Редът преди и след този в неговата част на деня. */
export function neighbours(event: ProgrammeEvent, blockId: number) {
  const index = event.blocks.findIndex((block) => block.id === blockId);
  return {
    earlier: index > 0 ? (event.blocks[index - 1] ?? null) : null,
    later: index >= 0 ? (event.blocks[index + 1] ?? null) : null,
  };
}

export function findPart(programme: Programme, id: number): ProgrammeEvent | null {
  return programme.events.find((event) => event.id === id) ?? null;
}

export function findBlock(programme: Programme, id: number): { event: ProgrammeEvent; block: ProgrammeBlock } | null {
  for (const event of programme.events) {
    const block = event.blocks.find((item) => item.id === id);
    if (block) return { event, block };
  }
  return null;
}

/** Има ли ред, който се мести с бутоните — тогава екранът обяснява какво правят. */
export function hasMovable(programme: Programme): boolean {
  return programme.events.some(
    (event) => event.blocks.length > 1 && event.blocks.some((block) => !block.is_surprise && !block.is_fixed_time),
  );
}

/** Изборът „в коя част“: видът стига; когато два са от един вид — и часът или мястото. */
export function partOptions(programme: Programme): { value: string; label: string }[] {
  return programme.events.map((event) => {
    const twin = programme.events.some((other) => other.id !== event.id && other.kind === event.kind);
    const detail = twin ? (event.event_time ? shortClock(event.event_time) : event.place_name) : "";
    return { value: String(event.id), label: [kindLabel(event), detail].filter(Boolean).join(", ") };
  });
}

/** Частта има ред, скрит от този човек — тогава сървърът не дава да я изтрие. */
export function hasSurprise(event: ProgrammeEvent): boolean {
  return event.blocks.some((block) => block.is_surprise);
}
