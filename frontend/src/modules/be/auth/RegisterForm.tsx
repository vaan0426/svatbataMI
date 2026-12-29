"use client";

import Link from "next/link";
import { Suspense, use, useActionState, useRef, useState, type FormEvent } from "react";

import { t } from "@/i18n";
import { categoryOf, isCategoryKey } from "@/lib/categories";
import { initialFormState } from "@/lib/forms";
import { FIRM_MODULES } from "@/lib/modules";
import { registerHref, routes } from "@/lib/routes";
import { Checkbox, Field, Input, KindIcon, Notice, PasswordInput, RadioCards, SubmitButton, useFocusOnError, type RadioOption } from "@/ui";

import { registerAction } from "./actions";
import { AnswersChoice } from "./AnswersChoice";
import { richText } from "./richText";

type Kind = "personal" | "business";
type FirmKinds = Promise<readonly string[] | null>;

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
 * Видовете за плочките: сродните (от един модул) един до друг, в реда на модулите; общите
 * („Превоз“, „Други“) накрая. Непознат за сайта вид не се показва.
 */
function kindTiles(kinds: readonly string[]): RadioOption[] {
  const place = (kind: string) => {
    const at = FIRM_MODULES.indexOf(categoryOf(kind).module);
    return at < 0 ? FIRM_MODULES.length : at;
  };
  return kinds
    .filter(isCategoryKey)
    .sort((one, other) => place(one) - place(other))
    .map((kind) => ({
      value: kind,
      label: (
        <>
          <KindIcon kind={kind} size="xs" />
          <span className="min-w-0">{categoryOf(kind).label}</span>
        </>
      ),
    }));
}

/**
 * Трите общи групи — питат вместо точните видове, когато списъкът им го няма. Стоят и в
 * <noscript> до „Зареждане…“: без скриптове браузърът не сменя чакащата част с готовата и
 * човекът би останал без избор.
 */
function GeneralGroups({ role, error }: { role?: string; error?: string }) {
  return (
    <RadioCards
      name="role"
      legend={t("auth.register.roleLegend")}
      defaultValue={role || undefined}
      error={error}
      options={[
        { value: "venue", label: t("auth.register.roleVenue") },
        { value: "vendor", label: t("auth.register.roleVendor"), description: t("auth.register.roleVendorText") },
        { value: "agency", label: t("auth.register.roleAgency") },
      ]}
    />
  );
}

/**
 * „Какво предлагате“. Чака списъка с видовете сам (в свой <Suspense>), за да не чака цялата
 * форма заспалия сървър. Без списък пита с трите общи групи.
 */
function FirmChoice({
  firmKinds,
  values,
  fieldErrors,
}: {
  firmKinds: FirmKinds | null;
  values: Record<string, string>;
  fieldErrors?: Record<string, string>;
}) {
  const tiles = kindTiles((firmKinds ? use(firmKinds) : null) ?? []);
  const firmError = fieldErrors?.firm_kind;

  if (tiles.length > 0) {
    return (
      <RadioCards
        name="firm_kind"
        variant="tiles"
        legend={t("auth.register.roleLegend")}
        defaultValue={values.firm_kind || undefined}
        error={firmError ?? fieldErrors?.role}
        options={tiles}
      />
    );
  }
  return <GeneralGroups role={values.role} error={fieldErrors?.role ?? firmError} />;
}

/**
 * Регистрация: вид профил (за сватба / за фирма), при фирма — какво предлага,
 * имейл, парола, имена по желание и задължителното съгласие.
 * defaultKind: кой вид е избран в началото (от адреса, например от „Регистрация за фирма“).
 * firmKinds: обещание за отворените видове фирми; null или празен списък — не се е заредил
 * и формата пита с трите общи групи, за да не спре регистрацията.
 * withAnswers: идва с отговорите за сватбата — само личен профил и отметка да влязат в него.
 * Веднъж оставена, отметката не изчезва след отказ (часът от „Запазете“ може да е минал).
 */
export function RegisterForm({
  defaultKind = "personal",
  firmKinds = null,
  withAnswers = false,
}: { defaultKind?: Kind; firmKinds?: FirmKinds | null; withAnswers?: boolean } = {}) {
  const [state, action] = useActionState(registerAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  const values = state.values ?? {};
  const askAnswers = withAnswers || values.keep_answers === "1";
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

      {askAnswers ? (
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
            <Suspense
              fallback={
                <>
                  <p role="status" className="text-14 text-muted">
                    {t("common.loading")}
                  </p>
                  <noscript>
                    <GeneralGroups role={values.role} error={state.fieldErrors?.role ?? state.fieldErrors?.firm_kind} />
                  </noscript>
                </>
              }
            >
              <FirmChoice firmKinds={firmKinds} values={values} fieldErrors={state.fieldErrors} />
            </Suspense>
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
