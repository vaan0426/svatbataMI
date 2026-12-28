import { t } from "@/i18n";
import { getSiteStatus } from "@/lib/api";
import { Card } from "@/ui";

import { DemoSignInForm } from "./DemoSignInForm";

// Пробният профил — само когато сървърът го предлага (GET /api/status/, пази се 60 секунди).
// Страницата го вика в <Suspense>, за да не чака входът заспалия сървър.

export async function DemoSignIn({ next }: { next: string | null }) {
  if (!(await getSiteStatus()).demo) return null;
  return (
    <Card tone="tint" padding="sm">
      <h2 className="text-18">{t("auth.signIn.demoTitle")}</h2>
      <DemoSignInForm next={next} />
    </Card>
  );
}
