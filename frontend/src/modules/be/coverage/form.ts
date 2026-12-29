import { t } from "@/i18n";
import type { CoverageInput, OwnerCoverage } from "@/lib/api/coverage";
import { formText } from "@/lib/forms";

import type { Parsed } from "../firmPage/form";

// Четене на формата „Къде работите“. FormState.values пази низове, затова градовете са през запетая.

const SCOPES = ["town", "towns", "country"] as const;

export function parseCoverageForm(formData: FormData): Parsed<CoverageInput> {
  const towns = formData.getAll("towns").filter((town): town is string => typeof town === "string");
  const values = { scope: formText(formData, "scope"), towns: towns.join(",") };
  const scope = SCOPES.find((item) => item === values.scope);
  const errors: Record<string, string> = {};
  if (!scope) errors.scope = t("errors.byContext.coverage.scope");
  else if (scope === "towns" && towns.length === 0) errors.towns = t("errors.byContext.coverage.towns");
  if (!scope || Object.keys(errors).length > 0) {
    return { ok: false, state: { ok: false, message: t("errors.checkFields"), fieldErrors: errors, values }, values };
  }
  return { ok: true, input: { scope, towns: scope === "towns" ? towns : [] }, values };
}

export function coverageValues(saved: Pick<OwnerCoverage, "scope" | "towns">): Record<string, string> {
  return { scope: saved.scope, towns: saved.towns.join(",") };
}
