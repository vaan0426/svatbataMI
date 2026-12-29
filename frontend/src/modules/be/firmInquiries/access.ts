import { notFound, redirect } from "next/navigation";

import type { MeBusiness } from "@/lib/api/types";
import { parseFirmId, signInHref } from "@/lib/routes";
import { getAccessToken, requireUser, type Session } from "@/lib/session";

// Кой може да отвори „Запитвания“ на една фирма: влязъл човек, който управлява фирмата — от
// всеки вид. Чужда и липсваща фирма са едно и също „Няма такава страница“. Целият HTML с 404
// идва още от proxy (src/lib/firmGate.ts); тук е втората преграда.

export interface OwnFirm {
  session: Session;
  firm: MeBusiness;
  token: string;
  /** Двойките виждат ли фирмата в момента. Невидима фирма не може да пише (сървърът отказва). */
  visible: boolean;
  /** Без потвърден имейл само се чете. */
  unverified: boolean;
}

/** Номер от адреса; нещо друго → „Няма такава страница“. */
export function idFromPath(raw: string): number {
  const id = parseFirmId(raw);
  if (id === null) notFound();
  return id;
}

export async function requireOwnFirm(rawFirm: string): Promise<OwnFirm> {
  // Без вход — към /vhod?next=<тази страница> (пътя го дава proxy).
  const session = await requireUser();
  const id = idFromPath(rawFirm);
  const firm = session.businesses.find((item) => item.id === id);
  if (!firm) notFound();
  const token = await getAccessToken();
  if (!token) redirect(signInHref());
  return {
    session,
    firm,
    token,
    visible: firm.status === "approved" && firm.is_listed !== false,
    unverified: !session.isDemo && !session.user.email_verified,
  };
}
