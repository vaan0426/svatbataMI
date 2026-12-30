import type { Metadata } from "next";

import { t } from "@/i18n";
import { lettersAreSent } from "@/lib/api";
import { REGISTER_KIND_PARAM } from "@/lib/routes";
import { redirectIfSignedIn } from "@/lib/session";
import { firstParam } from "@/modules/be/auth/authForms";
import { RegisterScreen } from "@/modules/be/auth/AuthScreens";
import { readDraftToSave } from "@/modules/mg/setup/draft";

// Регистрация. Модул: BE.
export const metadata: Metadata = {
  title: t("nav.pages.register"),
};

export default async function RegisterPage(props: PageProps<"/registracia">) {
  const query = await props.searchParams;
  // Влязъл човек отива на „next“ или на първата си страница.
  await redirectIfSignedIn(firstParam(query.next));
  // „Регистрация за фирма“ (/za-firmi) отваря формата с избран профил за фирма.
  const kind = firstParam(query[REGISTER_KIND_PARAM]) === "business" ? "business" : "personal";
  // Натиснал е „Запазете отговорите в профил“ преди малко. Без писма имейлът не може да се
  // потвърди и отметка няма (тук се стига и от „Вход“).
  const withAnswers = kind !== "business" && (await readDraftToSave()) !== null && (await lettersAreSent());
  return <RegisterScreen defaultKind={kind} withAnswers={withAnswers} />;
}
