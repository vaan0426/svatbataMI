import type { Metadata } from "next";

import { t } from "@/i18n";
import { redirectIfSignedIn } from "@/lib/session";
import { firstParam } from "@/modules/be/auth/authForms";
import { SignInScreen } from "@/modules/be/auth/AuthScreens";
import { readDraftToSave } from "@/modules/mg/setup/draft";

// Вход. Модул: BE.
export const metadata: Metadata = {
  title: t("nav.pages.signIn"),
};

export default async function SignInPage(props: PageProps<"/vhod">) {
  const query = await props.searchParams;
  const next = firstParam(query.next);
  // Влязъл човек отива на „next“ или на първата си страница.
  await redirectIfSignedIn(next);
  const withAnswers = (await readDraftToSave()) !== null;
  return <SignInScreen next={next} notice={firstParam(query.notice)} withAnswers={withAnswers} />;
}
