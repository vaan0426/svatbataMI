import { basicsPath, routes } from "@/lib/routes";
import type { Session } from "@/lib/session";

import { chooseWedding, hasRight, isActiveWedding } from "../wedding/plan";

// Накъде отива влязъл човек, който отвори въпросите на /zapochnete („Планирате“ на началната
// страница води там). Който вече има сватба, не бива да отговаря наново: предстоящата сватба,
// която той може да променя, се отваря в „Основни данни“ — там са същите въпроси. Без такава
// сватба — „Моята сватба“, където е формата за нова. Фирмата — в „Моята фирма“.

export function signedInStart({ kind, weddings }: Pick<Session, "kind" | "weddings">, now: Date = new Date()): string {
  if (kind === "business") return routes.myFirm;
  const wedding = chooseWedding(weddings, now);
  return wedding && isActiveWedding(wedding, now) && hasRight(wedding, "profile:write") ? basicsPath : routes.myWedding;
}
