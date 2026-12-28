import type { Metadata } from "next";

import { t } from "@/i18n";
import { ProfileScreen } from "@/modules/be/profile/ProfileScreen";

// „Профил“ — модул BE. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("nav.pages.profile"),
};

export default async function ProfilePage() {
  return <ProfileScreen />;
}
