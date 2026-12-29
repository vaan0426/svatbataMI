import { t } from "@/i18n";
import type { SetupStep } from "@/lib/routes";

// Общото между реда със стъпките, формата на въпроса и действието. Не е във файл с „use client“:
// ползва го и екранът на сървъра.

/** Формата на въпроса — бутоните на стъпките я изпращат отвън. */
export const STEP_FORM_ID = "setup-step";
/** Полето с натиснатата стъпка. */
export const GOTO_FIELD = "goto";

/** Кратката дума за стъпката: „Къде“, „Бюджет“ … „Преглед“. */
export const stepName = (step: SetupStep) => (step === "pregled" ? t("setup.tabs.pregled") : t(`setup.rows.${step}`));
