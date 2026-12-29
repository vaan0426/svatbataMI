import { t } from "@/i18n";
import type { ReactNode } from "react";

import { routes } from "@/lib/routes";
import { ButtonLink, Notice } from "@/ui";

import type { InquiryGate } from "./access";

// Едно честно изречение вместо бутон, който би отказал.

export function GateNote({
  status,
  children,
}: {
  status: Exclude<InquiryGate["status"], "ok">;
  /** What the person can do from here, under the sentence. */
  children?: ReactNode;
}) {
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
      {children}
    </Notice>
  );
}
