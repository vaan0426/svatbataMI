// Часовете на деня от програмата. Денят тече от 05:00 до 05:00 на следващата сутрин (същото
// правило като apps/weddings/programme.py): 00:30 е след вечерята, а не преди прическата.

export const DAY_MINUTES = 24 * 60;
/** В колко минути след полунощ започва денят. */
export const DAY_STARTS = 5 * 60;

/**
 * Часът, както човек го пише на телефон: „19:30“, „19.30“, „1930“, „930“, „19“; „24:30“ и „25“ са
 * след полунощ на същата вечер (до „28:59“). Връща „HH:MM“; не е час → null.
 */
export function parseClock(raw: string): string | null {
  const text = raw.trim().replace(/\s*([:.,])\s*/, "$1");
  const match = /^(\d{1,2})(?:[:.,\s]+(\d{2}))?$/.exec(text) ?? /^(\d{1,2})(\d{2})$/.exec(text);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2] ?? "0");
  if (hours > 28 || minutes > 59) return null;
  return `${String(hours % 24).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/** „19:30:00“ → „19:30“. */
export function shortClock(value: string): string {
  return value.slice(0, 5);
}

function minutesOf(clock: string): number {
  return Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
}

/** Колко минути след началото на деня е този час. */
export function dayOffset(clock: string): number {
  return (minutesOf(clock) - DAY_STARTS + DAY_MINUTES) % DAY_MINUTES;
}

/** Дали часът е след полунощ на същата вечер (преди 05:00). */
export function isAfterMidnight(clock: string): boolean {
  return minutesOf(clock) < DAY_STARTS;
}

/**
 * Колко минути трае ред от `from` до `to`. Край „05:00“ е краят на деня; край преди началото → null.
 * Край, равен на началото, е миг (0).
 */
export function duration(from: string, to: string): number | null {
  const start = dayOffset(from);
  let end = dayOffset(to);
  if (end === 0 && start > 0) end = DAY_MINUTES;
  return end >= start ? end - start : null;
}
