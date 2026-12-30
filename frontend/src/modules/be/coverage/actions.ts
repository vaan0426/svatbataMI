"use server";

import { t } from "@/i18n";
import { saveOwnerCoverage } from "@/lib/api";
import { failureState, type FormState } from "@/lib/forms";

import { formId } from "../firmPage/form";
import { broken, firmChanged, refused, writer } from "../firmPage/writer";

import { coverageValues, parseCoverageForm } from "./form";

/** „Запазете обхвата“: заменя целия избор. Чия е фирмата и какво може, решава сървърът. */
export async function saveCoverageAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseCoverageForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return refused(auth.refusal, parsed.values);
  if (!parsed.ok) return parsed.state;
  const firm = formId(formData, "firm");
  if (firm === null) return broken(parsed.values);

  const result = await saveOwnerCoverage(auth.token, firm, parsed.input);
  if (!result.ok) return failureState(result, "coverage", parsed.values);
  firmChanged(firm);
  return { ok: true, message: t("coverage.form.saved"), values: coverageValues(result.data) };
}
