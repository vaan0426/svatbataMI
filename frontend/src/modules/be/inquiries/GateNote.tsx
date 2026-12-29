import { t } from "@/i18n";
import { routes } from "@/lib/routes";
import { ButtonLink, Notice } from "@/ui";

import type { InquiryGate } from "./access";

// Едно честно изречение вместо бутон, който би отказал.

export function GateNote({ status }: { status: Exclude<InquiryGate["status"], "ok"> }) {
  return (
    <Notice
      tone="info"
      action={
        status === "noWedding" ? (
          <ButtonLink href={routes.myWedding} prefetch={false}>
            {t("inquiries.gate.createWedding")}
          </ButtonLink>
        ) : undefined
      }
    >
      {t(`inquiries.gate.${status}`)}
    </Notice>
  );
}
