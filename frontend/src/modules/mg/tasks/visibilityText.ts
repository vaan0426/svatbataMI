import { t } from "@/i18n";
import type { PersonalTrack } from "@/lib/api/tasks";

// Отделно от ключа (PrivacySwitch е клиентски): изречението се вика и от екрана на сървъра,
// а функция от файл с "use client" там не може да се извика — страницата пада.

/** Какво вижда другият; `alone` — той още не влиза в сватбата. */
export function visibilityText(mine: PersonalTrack, hidden: boolean, alone: boolean): string {
  if (alone) return t(hidden ? `tasks.plan.switch.hiddenAlone.${mine}` : `tasks.plan.switch.sharedAlone.${mine}`);
  return t(hidden ? `tasks.plan.switch.hidden.${mine}` : `tasks.plan.switch.shared.${mine}`);
}
