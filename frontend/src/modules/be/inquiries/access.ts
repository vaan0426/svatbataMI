import type { MeWedding } from "@/lib/api/types";
import type { Session } from "@/lib/session";

import { chooseWedding } from "../../mg/wedding/plan";

// Кой може да изпрати запитване — същото, което сървърът би позволил, за да няма бутон,
// който ще откаже: личен профил, сватба с право „запитвания“ (двамата от двойката),
// потвърден имейл. Пробният профил само гледа.

export type InquiryGate =
  | { status: "ok"; wedding: MeWedding }
  | { status: "demo" | "business" | "unverified" | "noWedding" | "helper" };

/**
 * Сватбата, за която се пита: по общото правило (mg/wedding/plan.ts, chooseWedding), но само
 * сред тези с право.
 */
export function inquiryWedding(
  weddings: readonly MeWedding[],
  now: Date = new Date(),
  right: "inquiries:read" | "inquiries:write" = "inquiries:write",
): MeWedding | null {
  return chooseWedding(
    weddings.filter((wedding) => wedding.rights.includes(right)),
    now,
  );
}

/**
 * Дали „Задачи“ отваря точно тази сватба. Екранът там избира измежду всички сватби на човека,
 * затова връзката към задача от друга сватба би показала чужд списък.
 */
export function opensInTasks(weddings: readonly MeWedding[], wedding: number, now?: Date): boolean {
  return chooseWedding(weddings, now)?.id === wedding;
}

export function inquiryGate(session: Pick<Session, "isDemo" | "kind" | "user" | "weddings">, now?: Date): InquiryGate {
  if (session.isDemo) return { status: "demo" };
  if (session.kind === "business") return { status: "business" };
  const wedding = inquiryWedding(session.weddings, now);
  // Помощник в чужда сватба: имейлът му не е пречката.
  if (!wedding && session.weddings.length > 0) return { status: "helper" };
  // Без потвърден имейл не се прави и сватба.
  if (!session.user.email_verified) return { status: "unverified" };
  return wedding ? { status: "ok", wedding } : { status: "noWedding" };
}

// Кой може да чете запитванията и разговорите: сървърът ги дава на двамата от двойката —
// и без потвърден имейл, и на пробния профил. Писането иска и двете.

export type ReaderGate =
  | {
      status: "ok";
      /** Сватбите с право на четене; първата е тази, чиито запитвания се показват. */
      weddings: [MeWedding, ...MeWedding[]];
    }
  | { status: "business" | "helper" | "noWedding" | "unverified" };

export function readerGate(session: Pick<Session, "kind" | "user" | "weddings">, now?: Date): ReaderGate {
  if (session.kind === "business") return { status: "business" };
  const first = inquiryWedding(session.weddings, now, "inquiries:read");
  if (first) {
    const others = session.weddings.filter((item) => item.id !== first.id && item.rights.includes("inquiries:read"));
    return { status: "ok", weddings: [first, ...others] };
  }
  if (session.weddings.length > 0) return { status: "helper" };
  return { status: session.user.email_verified ? "noWedding" : "unverified" };
}

/** Защо в тази сватба не се пише; null — пише се. */
export function writeBlock(
  session: Pick<Session, "isDemo" | "user">,
  wedding: MeWedding,
): "demo" | "unverified" | "rights" | null {
  if (session.isDemo) return "demo";
  if (!session.user.email_verified) return "unverified";
  return wedding.rights.includes("inquiries:write") ? null : "rights";
}
