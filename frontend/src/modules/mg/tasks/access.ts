import { redirect } from "next/navigation";

import { errorMessage } from "@/i18n/errors";
import { listWeddings } from "@/lib/api";
import type { Wedding } from "@/lib/api/types";
import { routes, signInHref, TASKS_PATH } from "@/lib/routes";
import { getAccessToken, requireUser, type Session } from "@/lib/session";

import { hasRight, pickWedding } from "../wedding/plan";

// Коя е сватбата на екраните със задачите и какво може човекът в нея. Сватбата се намира
// както в „Моята сватба“; правата идват от сървъра (apps/weddings/rights.py).

export type TaskWedding =
  /** Още няма сватба: екранът праща към „Моята сватба“. */
  | { status: "none" }
  | { status: "failed"; message: string }
  | {
      status: "found";
      session: Session;
      token: string;
      wedding: Wedding;
      canRead: boolean;
      /** Един от двамата: само те имат „Моят план“ и крият редове (apps/weddings/rights.py). */
      isCouple: boolean;
      /** Показват ли се формите: право да променя, не е пробният профил и имейлът е потвърден. */
      canWrite: boolean;
      /** Има право, но имейлът не е потвърден — вместо формите се казва защо. */
      unverified: boolean;
      /** Вижда ли разходите на сватбата (цените към задачите) — само двамата. */
      canSeeCosts: boolean;
      /** Whether this person reads the inquiries of the wedding: only the two of the couple. */
      canSeeInquiries: boolean;
    };

export async function findTaskWedding(): Promise<TaskWedding> {
  const session = await requireUser(TASKS_PATH);
  // Профил за фирма: „Моята сватба“ му казва, че страницата е за двойки.
  if (session.kind === "business") redirect(routes.myWedding);
  const token = await getAccessToken();
  if (!token) redirect(signInHref(TASKS_PATH));

  const list = await listWeddings(token);
  if (!list.ok) return { status: "failed", message: errorMessage(list, "wedding") };
  const picked = pickWedding(session.weddings, list.data.results);
  if (!picked) return { status: "none" };

  const { wedding, me } = picked;
  const allowed = !session.isDemo && hasRight(me, "tasks:write");
  return {
    status: "found",
    session,
    token,
    wedding,
    canRead: hasRight(me, "tasks:read"),
    isCouple: me?.my_role === "owner" || me?.my_role === "partner",
    canWrite: allowed && session.user.email_verified,
    unverified: allowed && !session.user.email_verified,
    canSeeCosts: hasRight(me, "budget:read"),
    canSeeInquiries: hasRight(me, "inquiries:read"),
  };
}
