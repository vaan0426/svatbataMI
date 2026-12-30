import type { Metadata } from "next";

import { t } from "@/i18n";
import { firstParam } from "@/modules/be/auth/authForms";
import { VerifyEmailScreen } from "@/modules/be/auth/AuthScreens";

// Връзката от писмото за потвърждаване: /verify-email?token=… (точният път на сървъра). Модул: BE.
// Ключът е в адреса — затова без индексиране и без „Referer“ към други сайтове. Не „no-referrer“: с него
// браузърът праща формата с Origin: null и без JavaScript сайтът я отказва.
export const metadata: Metadata = {
  title: t("nav.pages.verifyEmail"),
  robots: { index: false, follow: false },
  referrer: "same-origin",
};

export default async function VerifyEmailPage(props: PageProps<"/verify-email">) {
  const query = await props.searchParams;
  // searchParams вече е разкодиран (ключът съдържа ":" и "-").
  return <VerifyEmailScreen token={firstParam(query.token)} />;
}
