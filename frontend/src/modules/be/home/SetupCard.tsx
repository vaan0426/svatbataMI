"use client";

import { useActionState, useRef, type ReactNode } from "react";

import { t } from "@/i18n";
import type { City } from "@/lib/api/types";
import { Button, cx, Field, Notice, Select, SubmitButton, useFocusOnError } from "@/ui";

import { startSetupAction, type SetupFormState } from "../../mg/setup/actions";
import { EMPTY_FIELDS, LIMITS } from "../../mg/setup/answers";
import { RangeFields } from "../../mg/setup/RangeFields";
import { WhenDetails } from "../../mg/setup/WhenDetails";
import { VENUE_KIND } from "../search/filters";

import { CardFoot, cardGrid, cardRow, directClasses, Plate, PlateTitle, SETUP_TITLE_ID } from "./SetupPanel";

// Картата „Започнете със своята сватба“ за посетител, който още не е отговарял: къде, кога,
// гости и бюджет. Всичко може да остане празно. Server Action записва отговорите на
// устройството и отваря ресторантите, които отговарят (или всички въпроси). Подрежда се по
// собствената си широчина: в тясна колона въпросите са един под друг, до снимките — по два, в
// ден с двойка — по четири. Имена тук не се питат.

const CARD_KINDS = ["unknown", "seasons", "dates", "period"] as const;

export function SetupCard({
  cities,
  withVenues = true,
  today,
  sample,
}: {
  /** null — списъкът с градовете не се зареди. */
  cities: readonly City[] | null;
  withVenues?: boolean;
  today: string;
  /** Само за мострата на /vizia: свое id на заглавието; нищо не се изпраща и не води никъде. */
  sample?: { titleId: string };
}) {
  const [state, action] = useActionState<SetupFormState, FormData>(startSetupAction, {});
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  const titleId = sample?.titleId ?? SETUP_TITLE_ID;
  const fields = state.fields ?? { ...EMPTY_FIELDS, when: "unknown" };
  const errors = state.fieldErrors ?? {};
  const submitLabel = t(withVenues ? "setup.actions.see" : "setup.actions.seeAll");

  // key: след грешка полетата се показват наново с написаното. На широка карта подробностите
  // за „Кога“ са под четирите въпроса (order), а в реда на Tab — веднага след „Кога“.
  const content: ReactNode = (
    <>
      {state.message ? (
        <Notice tone="error" className="mb-3">
          {state.message}
        </Notice>
      ) : null}
      <div key={state.attempt ?? 0} data-when="" className={cardGrid}>
        <Field
          label={t("setup.city.label")}
          hint={cities === null ? t("home.setup.citiesMissing") : t("setup.city.hint")}
          error={errors.city}
          className="[&>p:not([id$=error])]:order-last"
        >
          <Select
            name="city"
            placeholder={t("setup.city.unknown")}
            options={(cities ?? []).map((city) => ({ value: city.slug, label: city.name }))}
            defaultValue={fields.city}
          />
        </Field>
        <Field label={t("setup.when.label")} error={errors.when}>
          <Select
            name="when"
            options={CARD_KINDS.map((kind) => ({ value: kind, label: t(`setup.when.cardKinds.${kind}`) }))}
            defaultValue={fields.when}
          />
        </Field>
        <WhenDetails
          kinds={["seasons", "dates", "period"]}
          fields={fields}
          errors={errors}
          today={today}
          dateCount={LIMITS.cardDates}
          place={cx(cardRow, "@min-[800px]:order-1")}
        />
        <RangeFields
          legend={t("setup.guests.label")}
          from={{ name: "guests_from", value: fields.guests_from, error: errors.guests_from }}
          to={{ name: "guests_to", value: fields.guests_to, error: errors.guests_to }}
        />
        <RangeFields
          legend={t("setup.budget.label")}
          from={{ name: "budget_from", value: fields.budget_from, error: errors.budget_from }}
          to={{ name: "budget_to", value: fields.budget_to, error: errors.budget_to }}
        />
        <div className={cx(cardRow, "flex flex-wrap items-center gap-x-5 gap-y-1 @min-[800px]:order-2")}>
          {sample ? (
            <Button size="lg" className="w-full @min-[440px]:w-auto">
              {submitLabel}
            </Button>
          ) : (
            <SubmitButton size="lg" className="w-full @min-[440px]:w-auto">
              {submitLabel}
            </SubmitButton>
          )}
          <button
            type={sample ? "button" : "submit"}
            name="next"
            value="questions"
            className={cx(directClasses, "mx-auto cursor-pointer @min-[440px]:mx-0")}
          >
            {t("setup.actions.allQuestions")}
          </button>
        </div>
      </div>
      {withVenues ? <input type="hidden" name="category" value={VENUE_KIND} /> : null}
      <CardFoot sample={Boolean(sample)} />
    </>
  );

  return (
    <Plate>
      <PlateTitle id={titleId} as={sample ? "h3" : "h2"} />
      {sample ? (
        <div role="group" aria-labelledby={titleId}>
          {content}
        </div>
      ) : (
        <form ref={formRef} action={action} noValidate aria-labelledby={titleId}>
          {content}
        </form>
      )}
    </Plate>
  );
}
