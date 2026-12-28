import { t } from "@/i18n";
import { getSiteStatus } from "@/lib/api";
import { Card } from "@/ui";

import { DemoSignInForm } from "./DemoSignInForm";

// Пробните профили — на двойка и на ресторант, всеки само когато сървърът го предлага
// (GET /api/status/, пази се 60 секунди). Страницата вика това в <Suspense>, за да не чака
// входът заспалия сървър.

export async function DemoSignIn({ next }: { next: string | null }) {
  const { demo, demo_venue: venue } = await getSiteStatus();
  if (!demo && !venue) return null;
  return (
    <Card tone="tint" padding="sm">
      <h2 className="text-18">{t("auth.signIn.demoTitle")}</h2>
      {demo ? <DemoSignInForm next={next} /> : null}
      {demo && venue ? <hr className="border-line" /> : null}
      {venue ? <DemoSignInForm next={next} profile="venue" /> : null}
    </Card>
  );
}
