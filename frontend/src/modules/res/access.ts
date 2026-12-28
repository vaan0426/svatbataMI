import { notFound, redirect } from "next/navigation";

import { getBusiness } from "@/lib/api";
import type { MeBusiness } from "@/lib/api/types";
import { parseFirmId, signInHref } from "@/lib/routes";
import { getAccessToken, requireUser, type Session } from "@/lib/session";

// Кой може да отвори екраните на един ресторант: влязъл човек, който управлява фирмата,
// и тя е ресторант или зала. Чужда, липсваща и друг вид фирма са едно и също „Няма такава
// страница“. Целият HTML с 404 идва още от proxy (src/lib/firmGate.ts); тук е втората преграда.

export interface OwnVenue {
  session: Session;
  firm: MeBusiness;
  token: string;
  /** Пробният профил само гледа — без форми и без бутони, които пишат. */
  canWrite: boolean;
  /** Без потвърден имейл: всичко се вижда, а защо не се записва, се казва. */
  unverified: boolean;
}

/** Номер от адреса; нещо друго → „Няма такава страница“. */
export function idFromPath(raw: string): number {
  const id = parseFirmId(raw);
  if (id === null) notFound();
  return id;
}

export async function requireOwnVenue(rawFirm: string): Promise<OwnVenue> {
  // Без вход — към /vhod?next=<тази страница> (пътя го дава proxy).
  const session = await requireUser();
  const id = idFromPath(rawFirm);
  const firm = session.businesses.find((item) => item.id === id && item.category === "venue");
  if (!firm) notFound();
  const token = await getAccessToken();
  if (!token) redirect(signInHref());
  const canWrite = !session.isDemo;
  return { session, firm, token, canWrite, unverified: canWrite && !session.user.email_verified };
}

/** Валутата на фирмата — от публичната ѝ страница; фирма, която двойките не виждат, няма такава и е в евро. */
export async function venueCurrency(firm: MeBusiness): Promise<string> {
  if (!firm.is_listed) return "EUR";
  const result = await getBusiness(firm.id);
  return result.ok ? result.data.currency : "EUR";
}
