"use client";

import Link from "next/link";
import { useActionState, useRef, useState, type FormEvent } from "react";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { registerHref, routes } from "@/lib/routes";
import { Checkbox, Field, Input, Notice, PasswordInput, RadioCards, SubmitButton, useFocusOnError } from "@/ui";

import { registerAction } from "./actions";
import { AnswersChoice } from "./AnswersChoice";
import { richText } from "./richText";

type Kind = "personal" | "business";

/** Връзка към условията или поверителността — отваря се в нов раздел, за да не се загуби формата. */
function LegalLink({ href, children }: { href: string; children: string }) {
  return (
    <Link href={href} target="_blank" rel="noopener" className="underline">
      {children}
      <span className="sr-only"> {t("auth.newTab")}</span>
    </Link>
  );
}

/**
 * Регистрация: вид профил (за сватба / за фирма), при фирма — какво предлага,
 * имейл, парола, имена по желание и задължителното съгласие.
 * defaultKind: кой вид е избран в началото (от адреса, например от „Регистрация за фирма“).
 */
export function RegisterForm({
  defaultKind = "personal",
  withAnswers = false,
}: { defaultKind?: Kind; withAnswers?: boolean } = {}) {
  const [state, action] = useActionState(registerAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  const values = state.values ?? {};
  const startKind: Kind = (values.account_kind || defaultKind) === "business" ? "business" : "personal";
  const [kind, setKind] = useState<Kind>(startKind);

  // Изборът на вид се следи на цялата форма — така RadioCards остава обикновено поле.
  const onChange = (event: FormEvent<HTMLFormElement>) => {
    const target = event.target;
    if (target instanceof HTMLInputElement && target.name === "account_kind") {
      setKind(target.value === "business" ? "business" : "personal");
    }
  };

  return (
    <form ref={formRef} action={action} onChange={onChange} noValidate className="flex flex-col gap-5">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}

      {withAnswers ? (
        // Дошъл е с отговорите за сватбата: профилът е за сватба; фирмата има своя връзка.
        <>
          <input type="hidden" name="account_kind" value="personal" />
          <AnswersChoice screen="register" checked={values.keep_answers !== ""} />
          <p className="text-14 text-muted">
            {t("answers.register.firm")}{" "}
            <Link href={registerHref({ kind: "business" })} className="inline-flex min-h-11 items-center underline">
              {t("answers.register.toFirm")}
            </Link>
          </p>
        </>
      ) : (
        <>
        <RadioCards
          name="account_kind"
          legend={t("auth.register.kindLegend")}
          defaultValue={startKind}
          error={state.fieldErrors?.account_kind}
          options={[
            { value: "personal", label: t("auth.register.kindPersonal"), description: t("auth.register.kindPersonalText") },
            { value: "business", label: t("auth.register.kindBusiness"), description: t("auth.register.kindBusinessText") },
          ]}
        />

        {kind === "business" ? (
          <RadioCards
            name="role"
            legend={t("auth.register.roleLegend")}
            defaultValue={values.role || undefined}
            error={state.fieldErrors?.role}
            options={[
              { value: "venue", label: t("auth.register.roleVenue") },
              { value: "vendor", label: t("auth.register.roleVendor"), description: t("auth.register.roleVendorText") },
              { value: "agency", label: t("auth.register.roleAgency") },
            ]}
          />
        ) : null}
        </>
      )}

      <Field label={t("auth.email")} error={state.fieldErrors?.email} required>
        <Input name="email" type="email" autoComplete="email" inputMode="email" defaultValue={values.email} />
      </Field>

      <Field label={t("auth.password")} hint={t("auth.passwordRules")} error={state.fieldErrors?.password} required>
        <PasswordInput name="password" autoComplete="new-password" />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("auth.optionalMark", { label: t("auth.register.firstName") })} error={state.fieldErrors?.first_name}>
          <Input name="first_name" autoComplete="given-name" maxLength={150} defaultValue={values.first_name} />
        </Field>
        <Field label={t("auth.optionalMark", { label: t("auth.register.lastName") })} error={state.fieldErrors?.last_name}>
          <Input name="last_name" autoComplete="family-name" maxLength={150} defaultValue={values.last_name} />
        </Field>
      </div>
      <p className="-mt-3 text-13 text-muted">{t("auth.register.namesHint")}</p>

      <Checkbox
        name="accept_terms"
        required
        defaultChecked={values.accept_terms === "1"}
        error={state.fieldErrors?.accept_terms}
        label={richText(t("auth.register.acceptTerms"), {
          terms: <LegalLink href={routes.terms}>{t("auth.register.termsLink")}</LegalLink>,
          privacy: <LegalLink href={routes.privacy}>{t("auth.register.privacyLink")}</LegalLink>,
        })}
      />

      <SubmitButton size="lg" fullWidth>
        {t("auth.register.submit")}
      </SubmitButton>
    </form>
  );
}
