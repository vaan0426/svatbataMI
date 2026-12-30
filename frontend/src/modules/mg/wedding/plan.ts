import { formatInteger, t, tn } from "@/i18n";
import type { FeatureAccess, MeWedding, Wedding, WeddingPlan, WeddingRight, WeddingRole } from "@/lib/api/types";
import { daysUntil, formatDateTime } from "@/lib/format";

// Планът и правата на сватбата — честно, както ги казва сървърът в GET /api/auth/me/:
// за всяка част режим (off / read / full), граница (null = без граница) и колко е ползвано.

export type CountedFeature = "guest_details" | "invitations" | "seating";
export type AllowanceKind = "off" | "read" | "limited" | "unlimited";

export interface Allowance {
  kind: AllowanceKind;
  /** „До 10 гости с подробности“, „Без граница“, „Не е в безплатния план“ … */
  text: string;
  /** „Досега: 3 от 10“ или null, ако сървърът не брои. */
  usage: string | null;
}

/** Какво позволява планът за една част; null, ако сървърът не е казал нищо за нея. */
export function featureAllowance(key: CountedFeature | "budget_detailed", feature: FeatureAccess | undefined): Allowance | null {
  if (!feature) return null;
  if (feature.mode === "off") return { kind: "off", text: t("wedding.allowance.off"), usage: null };
  if (feature.mode === "read") return { kind: "read", text: t("wedding.allowance.read"), usage: null };
  if (key === "budget_detailed") return { kind: "unlimited", text: t("wedding.allowance.included"), usage: null };

  const usage =
    feature.used === null
      ? null
      : feature.limit === null
        ? t("wedding.allowance.usedUnlimited", { used: formatInteger(feature.used) })
        : t("wedding.allowance.used", { used: formatInteger(feature.used), limit: formatInteger(feature.limit) });
  if (feature.limit === null) return { kind: "unlimited", text: t("wedding.allowance.unlimited"), usage };
  // Граница 0 при режим full е същото като „не е включено“.
  if (feature.limit <= 0) return { kind: "off", text: t("wedding.allowance.off"), usage: null };
  const amount = tn(`wedding.allowance.units.${key}`, feature.limit);
  return { kind: "limited", text: t("wedding.allowance.upTo", { amount }), usage };
}

export type PlanKind = "free" | "paid" | "provisional" | "readOnly";

/** Видът на плана: безплатен, платен, временно платен или само за преглед. */
export function planKind(plan: WeddingPlan | null | undefined): PlanKind {
  if (!plan) return "free";
  if (plan.state === "read_only") return "readOnly";
  if (plan.code === "wedding_package" && plan.state === "active") return "paid";
  if (plan.code === "wedding_package" && plan.state === "provisional") return "provisional";
  return "free";
}

/** Картата „Вашият план“: име и кратка бележка (без цена — още няма). */
export function planCard(plan: WeddingPlan | null | undefined): { name: string; note: string | null } {
  const kind = planKind(plan);
  const until = formatDateTime(plan?.valid_until);
  switch (kind) {
    case "paid":
      return { name: t("wedding.planCard.paid"), note: until ? t("wedding.planCard.paidUntil", { date: until }) : null };
    case "provisional":
      return {
        name: t("wedding.planCard.provisional"),
        note: until ? t("wedding.planCard.paidUntil", { date: until }) : null,
      };
    case "readOnly":
      return { name: t("wedding.planCard.readOnly"), note: t("wedding.planCard.readOnlyNote") };
    default:
      return { name: t("wedding.planCard.free"), note: t("wedding.planCard.freeNote") };
  }
}

export function hasRight(me: MeWedding | null | undefined, right: WeddingRight): boolean {
  return Boolean(me?.rights.includes(right));
}

/** Още не е минала: без дата или с дата днес и по-нататък (по българския календар). */
export function isActiveWedding(wedding: Pick<Wedding, "date">, now: Date = new Date()): boolean {
  if (wedding.date === null) return true;
  const days = daysUntil(wedding.date, now);
  return days === null || days >= 0;
}

/**
 * Коя сватба да покажем — едно правило за всички екрани: предстояща, в която е другият от
 * двойката (приел поканата на другия, той планира там, дори да има и своя); предстояща, в която
 * е собственик; всяка предстояща; последната минала, в която е собственик; последната минала,
 * в която е другият; накрая последната изобщо.
 * Сървърът подрежда списъка: без дата първо, после по дата.
 */
export function chooseWedding<W extends { date: string | null; my_role: WeddingRole | null }>(
  weddings: readonly W[],
  now: Date = new Date(),
): W | null {
  const as = (role: WeddingRole) => (wedding: W) => wedding.my_role === role;
  const active = weddings.filter((wedding) => isActiveWedding(wedding, now));
  const past = weddings.filter((wedding) => !isActiveWedding(wedding, now));
  return (
    active.find(as("partner")) ??
    active.find(as("owner")) ??
    active[0] ??
    past.filter(as("owner")).at(-1) ??
    past.filter(as("partner")).at(-1) ??
    weddings.at(-1) ??
    null
  );
}

/** Сватбата на екраните: chooseWedding над прочетения списък с ролята от GET /api/auth/me/. */
export function pickWedding(
  meWeddings: readonly MeWedding[],
  weddings: readonly Wedding[],
  now: Date = new Date(),
): { wedding: Wedding; me: MeWedding | null } | null {
  const meOf = (wedding: Wedding) => meWeddings.find((item) => item.id === wedding.id) ?? null;
  const rows = weddings.map((wedding) => ({ wedding, date: wedding.date, my_role: meOf(wedding)?.my_role ?? null }));
  const chosen = chooseWedding(rows, now)?.wedding;
  return chosen ? { wedding: chosen, me: meOf(chosen) } : null;
}

/** Формата за нова сватба: първата („first“), след минала сватба („passed“) или до чужда („own“). */
export type CreateVariant = "first" | "passed" | "own";

/**
 * Да има ли под показаната сватба форма за нова — и каква. Само ако човекът не води
 * предстояща сватба: след минала („passed“) или когато показаната е чужда, в която е
 * поканен (кум, родител — „own“). Партньорът в предстояща сватба — не; пробният профил — никога.
 */
export function extraCreateVariant(input: {
  readOnly: boolean;
  passed: boolean;
  ownsAnActive: boolean;
  role: WeddingRole | null;
}): Exclude<CreateVariant, "first"> | null {
  if (input.readOnly || input.ownsAnActive) return null;
  if (input.passed) return "passed";
  return input.role === "partner" ? null : "own";
}
