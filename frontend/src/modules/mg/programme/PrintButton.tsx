"use client";

import { t } from "@/i18n";
import { Button } from "@/ui";

/** Отваря печата на браузъра. */
export function PrintButton() {
  return (
    <Button size="lg" onClick={() => window.print()}>
      {t("programme.sheet.button")}
    </Button>
  );
}
