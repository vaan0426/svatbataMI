"use client";

import { useActionState, useEffect, useRef } from "react";

import { t } from "@/i18n";
import { firmHref } from "@/lib/routes";
import { Field, Notice, RadioCards, SubmitButton, Textarea, useFocusOnError } from "@/ui";

import { CarryingLink } from "../inquiries/CarriedLinks";

import { reportFirmAction } from "./actions";
import { KIND_OPTIONS, REPORT_TEXT_MAX, type ReportState } from "./form";

// Формата за сигнал и потвърждението на нейно място. При отказ написаното остава.

const NOTHING_SENT: ReportState = {};

export function ReportForm({ firm }: { firm: number }) {
  const [state, action] = useActionState(reportFirmAction, NOTHING_SENT);
  const form = useRef<HTMLFormElement>(null);
  useFocusOnError(form, state);
  if (state.sent) return <ReportSent firm={firm} {...state.sent} />;
  return (
    <form ref={form} action={action} noValidate aria-label={t("report.form.title")} className="flex flex-col gap-5">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <input type="hidden" name="firm" value={firm} />
      <RadioCards
        name="kind"
        legend={t("report.form.kind")}
        options={KIND_OPTIONS.map((kind) => ({
          value: kind,
          label: t(`report.kinds.${kind}.label`),
          description: t(`report.kinds.${kind}.text`),
        }))}
        defaultValue={state.values?.kind}
        error={state.fieldErrors?.kind}
      />
      <Field label={t("report.form.text")} hint={t("report.form.hint")} error={state.fieldErrors?.text}>
        <Textarea name="text" rows={6} maxLength={REPORT_TEXT_MAX} defaultValue={state.values?.text ?? ""} />
      </Field>
      <div>
        <SubmitButton>{t("report.form.submit")}</SubmitButton>
      </div>
    </form>
  );
}

/** Взима фокуса (и екрана), за да се чуе и да се види: формата над него вече я няма. */
function ReportSent({ firm, number, date, mail }: { firm: number } & NonNullable<ReportState["sent"]>) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);
  return (
    <div className="flex flex-col items-start gap-3">
      <div ref={box} tabIndex={-1} className="scroll-mt-4 self-stretch rounded-control">
        <Notice tone="success" title={t("report.sent.title")}>
          <p>{t("report.sent.text", { number, date })}</p>
          <p>{mail ? t("report.sent.mail") : t("report.sent.keep")}</p>
        </Notice>
      </div>
      <CarryingLink
        href={firmHref(firm)}
        back="keep"
        className="inline-flex min-h-11 items-center font-bold underline"
      >
        {t("report.backToFirm")}
      </CarryingLink>
    </div>
  );
}
