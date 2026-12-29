import type { Metadata } from "next";

import { t } from "@/i18n";
import { DONE_PARAM, SETUP_FROM_PARAM, SETUP_STEP_PARAM } from "@/lib/routes";
import { SetupScreen } from "@/modules/mg/setup/SetupScreen";

// Въпросите за сватбата без регистрация и прегледът им. Модул: MG.
export const metadata: Metadata = { title: t("setup.metaTitle") };

export default async function SetupPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const first = (key: string) => {
    const value = params[key];
    return Array.isArray(value) ? value[0] : value;
  };
  return <SetupScreen step={first(SETUP_STEP_PARAM)} from={first(SETUP_FROM_PARAM)} done={first(DONE_PARAM)} />;
}
