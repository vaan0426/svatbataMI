"use server";

import { refresh } from "next/cache";

import { t } from "@/i18n";
import { replaceVenueTerms } from "@/lib/api";
import { failureState, type FormState } from "@/lib/forms";

import { formId } from "./form";
import { parseTermsForm, termsFormValues } from "./terms";
import { broken, firmChanged, writer } from "./writer";

// Записът на условията. Както останалите действия: входът се проверява наново,
// пробният профил не стига до сървъра, а чия е фирмата, решава сървърът.

export async function saveTermsAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseTermsForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.values };
  if (!parsed.ok) return parsed.state;
  const firm = formId(formData, "firm");
  if (firm === null) return broken(parsed.values);

  const result = await replaceVenueTerms(auth.token, firm, parsed.input);
  if (!result.ok) return failureState(result, "terms", parsed.values);
  firmChanged(firm);
  refresh();
  // Полетата показват записаното: скритите суми, които не са пратени, се изчистват.
  return { ok: true, message: t("res.terms.saved"), values: termsFormValues(result.data) };
}
