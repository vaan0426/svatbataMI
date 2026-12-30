import type { Metadata } from "next";

import { t } from "@/i18n";
import { isInvitationPath } from "@/lib/routes";
import { redirectIfSignedIn } from "@/lib/session";
import { firstParam } from "@/modules/be/auth/authForms";
import { SignInScreen } from "@/modules/be/auth/AuthScreens";
import { readDraftToSave } from "@/modules/mg/setup/draft";

// Вход. Модул: BE.
export const metadata: Metadata = {
  title: t("nav.pages.signIn"),
  // „next“ може да носи връзка от покана (/zaedno/…): тя не отива в „Referer“ към други сайтове.
  referrer: "same-origin",
};

export default async function SignInPage(props: PageProps<"/vhod">) {
  const query = await props.searchParams;
  const next = firstParam(query.next);
  // Влязъл човек отива на „next“ или на първата си страница.
  await redirectIfSignedIn(next);
  // Дошъл от покана приема чужда сватба — за отговорите му тук не се говори.
  const withAnswers = !isInvitationPath(next ?? "") && (await readDraftToSave()) !== null;
  return <SignInScreen next={next} notice={firstParam(query.notice)} withAnswers={withAnswers} />;
}
