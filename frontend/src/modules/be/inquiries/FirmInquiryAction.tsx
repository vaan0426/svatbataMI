import { t } from "@/i18n";
import { loadInquiryLimits } from "@/lib/api";
import { getSessionState } from "@/lib/session";
import { Notice } from "@/ui";

import { inquiryGate } from "./access";
import { FirmSendLink } from "./CarriedLinks";
import { GateNote } from "./GateNote";

// Главното действие на страницата на фирма. Посетителят първо влиза и се връща при същата
// фирма; който не може да изпрати запитване, вижда защо.

async function SendButton({
  firm,
  kind,
  signedIn,
  hints,
}: {
  firm: number;
  kind: string;
  signedIn: boolean;
  hints: string[];
}) {
  const { firms_per_inquiry: max } = await loadInquiryLimits();
  return (
    <div className="flex flex-col items-start gap-1.5">
      <FirmSendLink firm={firm} kind={kind} max={max} signedIn={signedIn} />
      {hints.map((hint) => (
        <p key={hint} className="text-13 text-muted">
          {hint}
        </p>
      ))}
    </div>
  );
}

export async function FirmInquiryAction({ firm, kind, isDemo }: { firm: number; kind: string; isDemo: boolean }) {
  const state = await getSessionState();
  if (state.status === "unavailable") return <Notice tone="info">{t("inquiries.gate.unavailable")}</Notice>;
  // Примерна фирма не отговаря — казва се още преди бутона да отведе нанякъде.
  const demo = isDemo ? [t("inquiries.firmPage.demo")] : [];
  if (state.status === "signed-out") {
    return SendButton({ firm, kind, signedIn: false, hints: [t("inquiries.firmPage.signInHint"), ...demo] });
  }
  const gate = inquiryGate(state.session);
  if (gate.status !== "ok") return <GateNote status={gate.status} />;
  return SendButton({ firm, kind, signedIn: true, hints: isDemo ? demo : [t("inquiries.firmPage.hint")] });
}
