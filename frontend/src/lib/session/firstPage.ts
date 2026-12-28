import { routes } from "@/lib/routes";
import type { AccountKind } from "@/lib/api/types";

// Първата страница след вход: личен профил (двойка) → „Моята сватба“;
// профил за фирма → „Моята фирма“.

export function firstPageFor(user: { account_kind?: AccountKind }): string {
  return user.account_kind === "business" ? routes.myFirm : routes.myWedding;
}
