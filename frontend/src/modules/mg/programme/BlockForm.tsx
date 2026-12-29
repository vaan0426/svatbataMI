"use client";

import { useActionState, useRef } from "react";

import { t } from "@/i18n";
import type { ProgrammeSide } from "@/lib/api/programme";
import { initialFormState } from "@/lib/forms";
import { programmeHref, tasksHref } from "@/lib/routes";
import { ButtonLink, Checkbox, Field, Input, Notice, Select, SubmitButton, useFocusOnError, type SelectOption } from "@/ui";

import { createBlockAction, updateBlockAction } from "./actions";
import { LEAD_MAX, NOTE_MAX, TITLE_MAX, type BlockField } from "./form";

// Формата за реда: „create“ — нов ред в част от деня; „edit“ — промяна. Часовете се пишат с
// цифровата клавиатура („1930“). Работи и без JavaScript.

/** Какво казва формата за „Изненада“: отметка, защо я няма или че не успяхме да проверим. */
export type HideChoice =
  | { kind: "ask"; side: ProgrammeSide; oneLogin: boolean }
  | { kind: "noTrack" }
  | { kind: "unknown" };

export interface BlockFormProps {
  mode: "create" | "edit";
  wedding: number;
  /** Само за create: в коя част влиза редът. */
  part?: number;
  /** Само за edit. */
  block?: number;
  /** Само за edit, когато частите са повече от една. */
  parts?: readonly SelectOption[];
  initial?: Partial<Record<BlockField, string>>;
  hide: HideChoice;
  /** Фирмата, която сега отговаря за реда (вписана не на ръка). */
  leadFirm?: string;
}

const SIDE_TEXTS = {
  bride: { label: "programme.hide.labelBride", text: "programme.hide.textBride" },
  groom: { label: "programme.hide.labelGroom", text: "programme.hide.textGroom" },
} as const;

export function BlockForm({ mode, wedding, part, block, parts, initial, hide, leadFirm }: BlockFormProps) {
  const [state, action] = useActionState(mode === "create" ? createBlockAction : updateBlockAction, initialFormState);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusOnError(formRef, state);
  const value = (field: BlockField) => state.values?.[field] ?? initial?.[field] ?? "";
  const errors = state.fieldErrors ?? {};

  return (
    <form ref={formRef} action={action} noValidate className="flex flex-col gap-4">
      {state.message ? <Notice tone="error">{state.message}</Notice> : null}
      <input type="hidden" name="wedding" value={wedding} />
      {part === undefined ? null : <input type="hidden" name="part" value={part} />}
      {block === undefined ? null : <input type="hidden" name="block" value={block} />}

      <Field label={t("programme.block.title")} hint={t("programme.block.titleHint")} error={errors.title} required>
        <Input name="title" maxLength={TITLE_MAX} autoComplete="off" defaultValue={value("title")} />
      </Field>

      <div className="flex flex-col gap-1.5">
        <div className="grid items-start gap-3 sm:grid-cols-2">
          <Field label={t("programme.block.from")} hint={t("programme.block.fromHint")} error={errors.from} required>
            <Input name="from" inputMode="numeric" maxLength={5} autoComplete="off" defaultValue={value("from")} />
          </Field>
          <Field label={t("programme.block.to")} hint={t("programme.block.toHint")} error={errors.to}>
            <Input name="to" inputMode="numeric" maxLength={5} autoComplete="off" defaultValue={value("to")} />
          </Field>
        </div>
        <p className="text-13 text-muted">{t("programme.block.nightHint")}</p>
      </div>

      {parts ? (
        <Field label={t("programme.block.part")} error={errors.event}>
          <Select name="event" options={parts} defaultValue={value("event")} />
        </Field>
      ) : null}

      <Field label={t("programme.block.place")} error={errors.place_note}>
        <Input name="place_note" maxLength={NOTE_MAX} autoComplete="off" defaultValue={value("place_note")} />
      </Field>

      <Field
        label={t("programme.block.leadName")}
        hint={leadFirm ? t("programme.block.leadFirm", { name: leadFirm }) : undefined}
        error={errors.lead_name}
      >
        <Input name="lead_name" maxLength={LEAD_MAX} autoComplete="off" defaultValue={value("lead_name")} />
      </Field>

      <Checkbox name="fixed" label={t("programme.block.fixedLabel")} defaultChecked={value("fixed") === "1"} />

      <Checkbox
        name="guests"
        label={t("programme.block.guestsLabel")}
        hint={t("programme.block.guestsHint")}
        defaultChecked={value("guests") === "1"}
      />

      {hide.kind === "ask" ? (
        <div className="rounded-control bg-lilac px-4 py-2">
          <input type="hidden" name="hide_side" value={hide.side} />
          <Checkbox
            name="hide"
            label={t(SIDE_TEXTS[hide.side].label)}
            hint={
              <>
                {t(SIDE_TEXTS[hide.side].text)}
                {hide.oneLogin ? <span className="mt-1 block">{t("programme.hide.oneLogin")}</span> : null}
              </>
            }
            error={errors.hide}
            defaultChecked={value("hide") === "1"}
          />
        </div>
      ) : hide.kind === "noTrack" ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-14 text-muted">{t("programme.hide.noTrack")}</p>
          <ButtonLink href={tasksHref({ plan: "moy" })} prefetch={false} variant="quiet">
            {t("programme.hide.noTrackAction")}
          </ButtonLink>
        </div>
      ) : (
        <p className="text-14 text-muted">{t("programme.hide.unknown")}</p>
      )}

      <div className="flex flex-wrap gap-3">
        <SubmitButton size="lg">{mode === "create" ? t("programme.block.submit") : t("common.save")}</SubmitButton>
        <ButtonLink href={programmeHref} prefetch={false} variant="quiet" size="lg">
          {t("common.cancel")}
        </ButtonLink>
      </div>
    </form>
  );
}
