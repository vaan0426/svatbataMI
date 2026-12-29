import { t } from "@/i18n";
import { getSessionState } from "@/lib/session";
import { Notice } from "@/ui";

import { inquiryGate } from "./access";
import { FirmSendLink } from "./CarriedLinks";
import { GateNote } from "./GateNote";

// Главното действие на страницата на фирма. Посетителят първо влиза и се връща при същата
// фирма; който не може да изпрати запитване, вижда защо.

function SendButton({ firm, signedIn, hints }: { firm: number; signedIn: boolean; hints: string[] }) {
  return (
    <div className="flex flex-col items-start gap-1.5">
      <FirmSendLink firm={firm} signedIn={signedIn} />
      {hints.map((hint) => (
        <p key={hint} className="text-13 text-muted">
          {hint}
        </p>
      ))}
    </div>
  );
}

export async function FirmInquiryAction({ firm, isDemo }: { firm: number; isDemo: boolean }) {
  const state = await getSessionState();
  if (state.status === "unavailable") return <Notice tone="info">{t("inquiries.gate.unavailable")}</Notice>;
  // Примерна фирма не отговаря — казва се още преди бутона да отведе нанякъде.
  const demo = isDemo ? [t("inquiries.firmPage.demo")] : [];
  if (state.status === "signed-out") {
    return <SendButton firm={firm} signedIn={false} hints={[t("inquiries.firmPage.signInHint"), ...demo]} />;
  }
  const gate = inquiryGate(state.session);
  if (gate.status !== "ok") return <GateNote status={gate.status} />;
  return <SendButton firm={firm} signedIn hints={isDemo ? demo : [t("inquiries.firmPage.hint")]} />;
}
