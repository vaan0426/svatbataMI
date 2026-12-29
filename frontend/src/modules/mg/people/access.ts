import { redirect } from "next/navigation";

import { errorMessage } from "@/i18n/errors";
import { listWeddings } from "@/lib/api";
import type { MeWedding, Wedding } from "@/lib/api/types";
import { peoplePath, routes, signInHref } from "@/lib/routes";
import { getAccessToken, requireUser } from "@/lib/session";

import { hasRight, pickWedding } from "../wedding/plan";

// Чии гости се отварят и какво може човекът: сватбата се намира както в „Моята сватба“, правата
// идват от сървъра (apps/weddings/rights.py). Сървърът пази същото при всяка заявка.

export type PeopleWedding =
  /** Още няма сватба: екранът праща към „Моята сватба“. */
  | { status: "none" }
  | { status: "failed"; message: string }
  | {
      status: "found";
      token: string;
      wedding: Wedding;
      me: MeWedding | null;
      canRead: boolean;
      /** Показват ли се формите: право да променя, не е пробният профил и имейлът е потвърден. */
      canWrite: boolean;
      /** Има право, но имейлът не е потвърден — вместо формите се казва защо. */
      unverified: boolean;
      /** Може ли да смени очаквания брой на страницата „Основни данни“. */
      canEditWedding: boolean;
    };

export async function findPeopleWedding(): Promise<PeopleWedding> {
  const session = await requireUser(peoplePath);
  // Профил за фирма: „Моята сватба“ му казва, че страницата е за двойки.
  if (session.kind === "business") redirect(routes.myWedding);
  const token = await getAccessToken();
  if (!token) redirect(signInHref(peoplePath));

  const list = await listWeddings(token);
  if (!list.ok) return { status: "failed", message: errorMessage(list, "wedding") };
  const picked = pickWedding(session.weddings, list.data.results);
  if (!picked) return { status: "none" };

  const { wedding, me } = picked;
  const allowed = !session.isDemo && hasRight(me, "guests:write");
  return {
    status: "found",
    token,
    wedding,
    me,
    canRead: hasRight(me, "guests:read"),
    canWrite: allowed && session.user.email_verified,
    unverified: allowed && !session.user.email_verified,
    canEditWedding: !session.isDemo && hasRight(me, "profile:write"),
  };
}
