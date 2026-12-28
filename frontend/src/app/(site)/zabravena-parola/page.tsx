import type { Metadata } from "next";

import { t } from "@/i18n";
import { ForgotPasswordScreen } from "@/modules/be/auth/AuthScreens";

// Забравена парола. Модул: BE.
export const metadata: Metadata = {
  title: t("nav.pages.forgotPassword"),
};

export default function ForgotPasswordPage() {
  return <ForgotPasswordScreen />;
}
