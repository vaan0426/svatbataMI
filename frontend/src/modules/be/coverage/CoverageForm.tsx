"use client";

import { useState } from "react";

import { t } from "@/i18n";
import { Checkbox, RadioCards, SubmitButton } from "@/ui";

import { useSaveForm } from "../firmPage/PageForms";

import { saveCoverageAction } from "./actions";

// Формата „Къде работите“. Списъкът с градове се показва само при „В избрани градове“ — само със
// стилове, за да работи и без JavaScript.

export function CoverageForm({
  firm,
  initial,
  ownTown,
  towns,
}: {
  firm: number;
  initial: Record<string, string>;
  ownTown: string;
  /** Градовете за отмятане, без своя. */
  towns: ReadonlyArray<{ slug: string; name: string }>;
}) {
  // Данните от отварянето: по-нови от сървъра (сменен свой град) не връщат незаписаното.
  const [opened] = useState(initial);
  const { action, formRef, value, note, errors } = useSaveForm(saveCoverageAction, opened);
  const scope = value("scope");
  const chosen = value("towns").split(",");
  const errorId = errors.towns ? "coverage-towns-error" : undefined;
  return (
    <form ref={formRef} action={action} noValidate className="group flex flex-col gap-4">
      {note}
      <input type="hidden" name="firm" value={firm} />
      {/* The key: after a save or a refusal the fields start again from what was sent. */}
      <div key={`${scope}|${value("towns")}`} className="flex flex-col gap-4">
        <RadioCards
          name="scope"
          legend={t("coverage.form.legend")}
          defaultValue={scope}
          error={errors.scope}
          options={[
            { value: "town", label: t("coverage.form.town"), description: ownTown },
            { value: "towns", label: t("coverage.form.towns"), description: t("coverage.form.townsText") },
            { value: "country", label: t("coverage.form.country"), description: t("coverage.form.countryText") },
          ]}
        />
        <fieldset className="hidden min-w-0 flex-col gap-1 group-has-[input[value=towns]:checked]:flex">
          <legend className="text-13 font-bold text-muted">{t("coverage.form.townsLegend")}</legend>
          <p className="text-13 text-muted">{t("coverage.form.townsHint")}</p>
          <div className="grid gap-x-4 sm:grid-cols-2 md:grid-cols-3">
            {towns.map((town, index) => (
              <Checkbox
                key={town.slug}
                name="towns"
                value={town.slug}
                label={town.name}
                defaultChecked={chosen.includes(town.slug)}
                aria-describedby={errorId}
                data-invalid={errors.towns && index === 0 ? "" : undefined}
              />
            ))}
          </div>
          {errors.towns ? (
            <p id={errorId} className="text-14 font-semibold text-error">
              {errors.towns}
            </p>
          ) : null}
        </fieldset>
      </div>
      <div>
        <SubmitButton size="lg">{t("coverage.form.submit")}</SubmitButton>
      </div>
    </form>
  );
}
