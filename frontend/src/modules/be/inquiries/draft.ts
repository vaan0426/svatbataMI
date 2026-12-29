// Написаното във формата, докато двойката отиде в търсенето за още фирми. Стои само в този
// раздел на браузъра и се взима веднъж — след връщането не остава нищо.

export type Draft = Record<"message" | "event_date" | "guests_count", string>;

const FIELDS = ["message", "event_date", "guests_count"] as const;

/** Отделно за всяка сватба и задача: текст по скрита задача не изскача в друго запитване. */
export function draftKey(wedding: number, task: number | null): string {
  return `zapitvane-chernova:${wedding}:${task ?? 0}`;
}

function field(form: HTMLFormElement, name: string): HTMLInputElement | HTMLTextAreaElement | null {
  const found = form.elements.namedItem(name);
  return found instanceof HTMLInputElement || found instanceof HTMLTextAreaElement ? found : null;
}

/** Браузър без хранилище не пречи: формата просто ще е празна след връщането. */
export function keepDraft(key: string, form: HTMLFormElement | null): void {
  if (!form) return;
  const draft = Object.fromEntries(FIELDS.map((name) => [name, field(form, name)?.value ?? ""]));
  try {
    window.sessionStorage.setItem(key, JSON.stringify(draft));
  } catch {
    return;
  }
}

export function restoreDraft(key: string, form: HTMLFormElement | null): void {
  if (!form) return;
  let draft: Partial<Draft> | null = null;
  try {
    draft = JSON.parse(window.sessionStorage.getItem(key) ?? "null") as Partial<Draft> | null;
    window.sessionStorage.removeItem(key);
  } catch {
    return;
  }
  for (const name of FIELDS) {
    const value = draft?.[name];
    const input = field(form, name);
    if (input && typeof value === "string") input.value = value;
  }
}
