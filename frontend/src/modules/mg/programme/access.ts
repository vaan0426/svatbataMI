import { redirect } from "next/navigation";

import { listWeddings } from "@/lib/api";
import type { ApiFailure } from "@/lib/api/core";
import type { ProgrammeWedding } from "@/lib/api/programme";
import { programmeHref, routes, signInHref } from "@/lib/routes";
import { getAccessToken, requireUser, type Session } from "@/lib/session";

import { pickWedding } from "../wedding/plan";

// Чия програма се отваря: сватбата се намира точно както в „Моята сватба“. Без сватба (и профил
// за фирма) човек отива там — оттам се създава. Програмата променят само двамата от двойката;
// помощниците и пробният профил само гледат. Сървърът пази същото.

export type ProgrammeAccess =
  | { ok: false; failure: ApiFailure }
  | {
      ok: true;
      session: Session;
      token: string;
      wedding: ProgrammeWedding;
      /** Един от двамата от двойката. */
      couple: boolean;
      /** Показват ли се форми и бутони, които пишат. */
      canWrite: boolean;
      /** Без потвърден имейл: всичко се вижда, а защо не се записва, се казва. */
      unverified: boolean;
    };

/** `next` — къде се връща човекът след вход (листът за печат подава своя адрес). */
export async function requireProgramme(next: string = programmeHref): Promise<ProgrammeAccess> {
  const session = await requireUser(next);
  if (session.kind === "business") redirect(routes.myWedding);
  const token = await getAccessToken();
  if (!token) redirect(signInHref(next));

  const list = await listWeddings(token);
  if (!list.ok) return { ok: false, failure: list };
  const picked = pickWedding(session.weddings, list.data.results);
  if (!picked) redirect(routes.myWedding);

  const role = picked.me?.my_role;
  const couple = role === "owner" || role === "partner";
  const canWrite = couple && !session.isDemo;
  return {
    ok: true,
    session,
    token,
    wedding: picked.wedding,
    couple,
    canWrite,
    unverified: canWrite && !session.user.email_verified,
  };
}
