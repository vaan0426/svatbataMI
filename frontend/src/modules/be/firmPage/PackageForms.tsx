"use client";

import { createContext, useActionState, useContext, useEffect, useRef, type ReactNode } from "react";

import { t } from "@/i18n";
import { initialFormState, type FormState } from "@/lib/forms";
import { ButtonLink, Checkbox, Field, Input, Notice, RadioCards, Select, SubmitButton, Textarea, useFocusOnError } from "@/ui";

import { createPackageAction, deletePackageAction, packageRowAction, updatePackageAction } from "./actions";
import { NAME_MAX, PACKAGE_UNITS, PRICING } from "./form";
import { useShowSuccess } from "../firmInquiries/useShowSuccess";

// Формите на „Услуги и цени“: нова и промяна, местене и скриване от реда, потвърждение за триене.

const unitOptions = PACKAGE_UNITS.map((unit) => ({ value: unit, label: t(`firm.packages.unit.${unit}`) }));
const pricingOptions = [
  { value: PRICING.priced, label: t("firmPage.packages.priced") },
  { value: PRICING.request, label: t("firmPage.packages.onRequest") },
];

export function PackageForm({
  firm,
  id,
  currency,
  initial,
  savedPrice,
  cancelHref,
}: {
  firm: number;
  /** Номерът на услугата при промяна; без него — нова. */
  id?: number;
  currency: string;
  initial?: Record<string, string>;
  /** Записаната в момента цена с мярката ѝ; null или липсва — услугата няма цена. */
  savedPrice?: string | null;
  cancelHref?: string;
}) {
  const creating = id === undefined;
  const [state, action] = useActionState(creating ? createPackageAction : updatePackageAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  useShowSuccess(formRef, state);
  const errors = state.fieldErrors ?? {};
  const value = (name: string, fallback = "") => state.values?.[name] ?? initial?.[name] ?? fallback;

  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {state.message ? (
        <Notice tone={state.ok ? "success" : "error"} className="scroll-my-4">
          {state.message}
        </Notice>
      ) : null}
      <input type="hidden" name="firm" value={firm} />
      {creating ? null : <input type="hidden" name="package" value={id} />}
      <Field label={t("firmPage.packages.name")} hint={t("firmPage.packages.nameHint")} error={errors.name} required>
        <Input name="name" maxLength={NAME_MAX} autoComplete="off" defaultValue={value("name")} />
      </Field>
      <Field label={t("firmPage.packages.description")} error={errors.description}>
        <Textarea name="description" rows={3} defaultValue={value("description")} />
      </Field>
      <div className="group/pricing flex flex-col gap-4">
        <RadioCards
          name="pricing"
          legend={t("firmPage.packages.pricing")}
          variant="segmented"
          options={pricingOptions}
          defaultValue={value("pricing", PRICING.priced)}
        />
        <div className="grid gap-4 group-has-[input[value=request]:checked]/pricing:hidden sm:grid-cols-2">
          <Field
            label={currency === "EUR" ? t("firmPage.packages.price") : t("firmPage.packages.priceOther", { currency })}
            error={errors.price}
            required
          >
            <Input name="price" inputMode="decimal" autoComplete="off" defaultValue={value("price")} />
          </Field>
          <Field label={t("firmPage.packages.unit")} error={errors.unit}>
            <Select name="unit" options={unitOptions} defaultValue={value("unit", "event")} />
          </Field>
        </div>
        <div className="hidden flex-col gap-2 group-has-[input[value=request]:checked]/pricing:flex">
          <p className="text-14 text-muted">{t("firmPage.packages.onRequestNote")}</p>
          {savedPrice ? (
            <Notice tone="warning">{t("firmPage.packages.priceWillGo", { price: savedPrice })}</Notice>
          ) : null}
        </div>
      </div>
      {savedPrice ? <input type="hidden" name="had_price" value="1" /> : null}
      <Checkbox name="is_active" label={t("firmPage.packages.visible")} defaultChecked={value("is_active", "1") === "1"} />
      <div className="flex flex-wrap gap-3">
        <SubmitButton size="lg">{creating ? t("firmPage.packages.add") : t("common.save")}</SubmitButton>
        {cancelHref ? (
          <ButtonLink href={cancelHref} prefetch={false} variant="quiet" size="lg">
            {t("common.cancel")}
          </ButtonLink>
        ) : null}
      </div>
    </form>
  );
}

// Местенето и скриването: обикновени форми с едно общо състояние за целия списък, та на екрана
// стои само последната бележка (както при редовете на програмата).

const RowContext = createContext<{ state: FormState; action: (formData: FormData) => void } | null>(null);

export function PackageRows({ children }: { children: ReactNode }) {
  const [state, action] = useActionState(packageRowAction, initialFormState);
  return <RowContext value={{ state, action }}>{children}</RowContext>;
}

export function RowButtons({
  firm,
  id,
  name,
  active,
  earlier,
  later,
}: {
  firm: number;
  id: number;
  name: string;
  active: boolean;
  earlier: boolean;
  later: boolean;
}) {
  const rows = useContext(RowContext);
  if (!rows) throw new Error("PackageRows is missing");
  const { state, action } = rows;
  const mine = state.values?.package === String(id) ? state : null;
  const noteRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const note = noteRef.current;
    if (!note || !mine?.message) return;
    note.scrollIntoView?.({ block: "nearest" });
    note.focus({ preventScroll: true });
  }, [mine]);

  const button = (step: "earlier" | "later" | "hide" | "show") => (
    <form action={action}>
      <input type="hidden" name="firm" value={firm} />
      <input type="hidden" name="package" value={id} />
      <input type="hidden" name="step" value={step} />
      <SubmitButton variant="quiet" aria-label={t(`firmPage.packages.${step}Name`, { name })}>
        {t(`firmPage.packages.${step}`)}
      </SubmitButton>
    </form>
  );

  return (
    <>
      {mine?.message ? (
        <div ref={noteRef} tabIndex={-1} className="order-first w-full">
          <Notice tone={mine.ok ? "success" : "error"}>{mine.message}</Notice>
        </div>
      ) : null}
      {button(active ? "hide" : "show")}
      {earlier ? button("earlier") : null}
      {later ? button("later") : null}
    </>
  );
}

export function DeletePackageForm({ firm, id, cancelHref }: { firm: number; id: number; cancelHref: string }) {
  const [state, action] = useActionState(deletePackageAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  return (
    <form ref={formRef} action={action} className="flex flex-col gap-3">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <p className="text-16">{t("firmPage.packages.removeText")}</p>
      <p className="text-16 font-bold">{t("firmPage.packages.removeFinal")}</p>
      <input type="hidden" name="firm" value={firm} />
      <input type="hidden" name="package" value={id} />
      <div className="flex flex-wrap gap-3">
        <SubmitButton variant="danger">{t("firmPage.packages.removeConfirm")}</SubmitButton>
        <ButtonLink href={cancelHref} prefetch={false} variant="quiet">
          {t("common.cancel")}
        </ButtonLink>
      </div>
    </form>
  );
}
