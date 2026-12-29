import { t, tAny } from "@/i18n";
import type { RecipientStatus } from "@/lib/api/inquiries";
import { Badge, type BadgeTone } from "@/ui";

// Докъде е стигнало запитването при една фирма — с думите за двойката.

const TONES: Record<RecipientStatus, BadgeTone> = {
  new: "outline",
  seen: "outline",
  answered: "success",
  offer: "success",
  accepted: "success",
  declined: "warning",
  closed: "outline",
};

export function RecipientState({ status, gone = false }: { status: RecipientStatus; gone?: boolean }) {
  // Фирма, която вече не се показва, не може да отговори — „чака отговор“ не се казва.
  const waiting = status === "new" || status === "seen";
  return (
    <>
      {gone && waiting ? null : (
        <Badge tone={TONES[status] ?? "outline"}>{tAny(`inquiries.state.${status}`, "inquiries.state.new")}</Badge>
      )}
      {gone ? <Badge tone="warning">{t("inquiries.state.gone")}</Badge> : null}
    </>
  );
}
