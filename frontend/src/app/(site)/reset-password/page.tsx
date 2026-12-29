import type { Metadata } from "next";

import { t } from "@/i18n";
import { firstParam } from "@/modules/be/auth/authForms";
import { ResetPasswordScreen } from "@/modules/be/auth/AuthScreens";

// Връзката от писмото за нова парола: /reset-password?token=… (точният път на сървъра). Модул: BE.
// Ключът е в адреса — затова без индексиране и без „Referer“ към други сайтове. Не „no-referrer“: с него
// браузърът праща формата с Origin: null и без JavaScript сайтът я отказва.
export const metadata: Metadata = {
  title: t("nav.pages.resetPassword"),
  robots: { index: false, follow: false },
  referrer: "same-origin",
};

export default async function ResetPasswordPage(props: PageProps<"/reset-password">) {
  const query = await props.searchParams;
  return <ResetPasswordScreen token={firstParam(query.token)} />;
}
