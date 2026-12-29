import { redirect } from "next/navigation";

import { errorMessage } from "@/i18n/errors";
import { listWeddings } from "@/lib/api";
import type { Wedding } from "@/lib/api/types";
import { BUDGET_PATH, routes, signInHref } from "@/lib/routes";
import { getAccessToken, requireUser } from "@/lib/session";

import { hasRight, pickWedding } from "../wedding/plan";

// Чии са разходите на екрана и какво може човекът. Сватбата се намира както в „Моята сватба“;
// правата идват от сървъра (apps/weddings/rights.py): сметката виждат и променят само двамата.

export type BudgetWedding =
  | { status: "none" }
  | { status: "failed"; message: string }
  | {
      status: "found";
      token: string;
      wedding: Wedding;
      canRead: boolean;
      /** Показват ли се формите: право да променя, не е пробният профил и имейлът е потвърден. */
      canWrite: boolean;
      /** Има право, но имейлът не е потвърден — вместо формите се казва защо. */
      unverified: boolean;
      /** Може ли да смени бюджета (формата „Основни данни“ на „Моята сватба“). */
      canEditBudget: boolean;
    };

export async function findBudgetWedding(): Promise<BudgetWedding> {
  const session = await requireUser(BUDGET_PATH);
  // Профил за фирма: „Моята сватба“ му казва, че страницата е за двойки.
  if (session.kind === "business") redirect(routes.myWedding);
  const token = await getAccessToken();
  if (!token) redirect(signInHref(BUDGET_PATH));

  const list = await listWeddings(token);
  if (!list.ok) return { status: "failed", message: errorMessage(list, "wedding") };
  const picked = pickWedding(session.weddings, list.data.results);
  if (!picked) return { status: "none" };

  const { wedding, me } = picked;
  const allowed = !session.isDemo && hasRight(me, "budget:write");
  return {
    status: "found",
    token,
    wedding,
    canRead: hasRight(me, "budget:read"),
    canWrite: allowed && session.user.email_verified,
    unverified: allowed && !session.user.email_verified,
    canEditBudget: !session.isDemo && hasRight(me, "profile:write") && hasRight(me, "budget:write"),
  };
}
