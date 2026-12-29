import { notFound, redirect } from "next/navigation";

import type { MeBusiness } from "@/lib/api/types";
import { parseFirmId, signInHref } from "@/lib/routes";
import { getAccessToken, requireUser, type Session } from "@/lib/session";

// Кой може да отвори сделките на една фирма: влязъл човек, който я управлява — от всеки вид и
// във всяко състояние (сървърът пази сделките и на фирма, която двойките вече не виждат).
// Чужда и липсваща фирма са едно и също „Няма такава страница“. Целият HTML с 404 идва още
// от proxy (src/lib/firmGate.ts); тук е втората преграда.

export interface OwnFirm {
  session: Session;
  firm: MeBusiness;
  token: string;
  /** Пробният профил само гледа — без форми и без бутони, които пишат. */
  canWrite: boolean;
  /** Без потвърден имейл: всичко се вижда, а защо не се записва, се казва. */
  unverified: boolean;
}

export async function requireOwnFirm(rawFirm: string): Promise<OwnFirm> {
  // Без вход — към /vhod?next=<тази страница> (пътя го дава proxy).
  const session = await requireUser();
  const id = parseFirmId(rawFirm);
  const firm = session.businesses.find((item) => item.id === id);
  if (!firm) notFound();
  const token = await getAccessToken();
  if (!token) redirect(signInHref());
  const canWrite = !session.isDemo;
  return { session, firm, token, canWrite, unverified: canWrite && !session.user.email_verified };
}
