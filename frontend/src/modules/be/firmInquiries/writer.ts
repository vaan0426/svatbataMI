import { t, type MessageKey } from "@/i18n";
import { formText } from "@/lib/forms";
import { parseFirmId } from "@/lib/routes";
import { getAccessToken, getSession } from "@/lib/session";

// Кой пише и по кое запитване — общото начало на действията на тези екрани (само на сървъра).
// Всяко действие проверява входа наново; пробният профил не стига до сървъра. Чия е фирмата,
// решава сървърът.

export async function writeTarget(formData: FormData, demoText: MessageKey) {
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) return { refusal: t("errors.signInNeeded") };
  if (session.isDemo) return { refusal: t(demoText) };
  const firm = parseFirmId(formText(formData, "firm"));
  const inquiry = parseFirmId(formText(formData, "inquiry"));
  if (firm === null || inquiry === null) return { refusal: t("errors.generic") };
  return { token, firm, inquiry };
}
