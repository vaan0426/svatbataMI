import type { Metadata } from "next";

import { t } from "@/i18n";
import { CheckEmailScreen } from "@/modules/be/auth/AuthScreens";

// „Проверете пощата“ след регистрация. Модул: BE.
export const metadata: Metadata = {
  title: t("nav.pages.checkEmail"),
  robots: { index: false, follow: false },
};

export default function CheckEmailPage() {
  return <CheckEmailScreen />;
}
