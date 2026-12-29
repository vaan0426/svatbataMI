"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { t } from "@/i18n";
import { addFavourite, changeFavourite, removeFavourite } from "@/lib/api";
import type { FormState } from "@/lib/forms";
import { getAccessToken, getSession } from "@/lib/session";

import { doneHref, DONE, favouriteFailure, formId, keptCarried, parseChangeForm, removeStepHref } from "./form";
import type { HeartState } from "./state";

// Действията на сърцето и на „Любими“. Всяко проверява входа наново; пробният профил не стига
// до сървъра. Чий е редът и какво може човекът, решава само сървърът. refresh() — за да не
// покаже „назад“ стара страница със старо сърце (сърцето опреснява само, вижте Heart.tsx).

type Writer = { token: string; refusal?: never } | { token?: never; refusal: string };

// Не се изнася: изнесена от файл с "use server" функция става адрес, а тази връща ключа.
async function writer(): Promise<Writer> {
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) return { refusal: t("errors.signInNeeded") };
  if (session.isDemo) return { refusal: t("errors.demoReadOnly") };
  return { token };
}

const turn = () => crypto.randomUUID().slice(0, 8);

/** Отказ на сървъра: редът вече има бележка и не се трие без потвърждение. */
const HAS_NOTE = "favourite_has_note";

/** Натискане на сърцето: с поле „favourite“ маха този ред, без него добавя фирмата. */
export async function heartAction(_prev: HeartState, formData: FormData): Promise<HeartState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal };
  const wedding = formId(formData, "wedding");
  const broken: FormState = { ok: false, message: t("errors.generic") };
  if (wedding === null) return broken;

  if (formData.has("favourite")) {
    const favourite = formId(formData, "favourite");
    if (favourite === null) return broken;
    // Бележка, написана след отварянето на страницата, не се трие с едно натискане.
    const result = await removeFavourite(auth.token, wedding, favourite, { onlyWithoutNote: true });
    if (!result.ok && result.code === HAS_NOTE) return { ok: false, noted: favourite };
    // Вече го няма (другият го е махнал) — това е същото, което човекът искаше.
    if (!result.ok && result.status !== 404) return favouriteFailure(result);
  } else {
    const business = formId(formData, "business");
    if (business === null) return broken;
    const result = await addFavourite(auth.token, wedding, business, formId(formData, "task"));
    if (!result.ok) return favouriteFailure(result);
  }
  return { ok: true };
}

/** „Махнете“ в „Любими“. */
export async function removeFavouriteAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal };
  const wedding = formId(formData, "wedding");
  const favourite = formId(formData, "favourite");
  if (wedding === null || favourite === null) return { ok: false, message: t("errors.generic") };

  // „Махнете“ направо от реда не трие бележка; потвърдената стъпка я трие.
  const onlyWithoutNote = formData.has("unnoted");
  const result = await removeFavourite(auth.token, wedding, favourite, { onlyWithoutNote });
  if (!result.ok && result.code === HAS_NOTE) {
    refresh();
    // Стъпката показва бележката и пита.
    redirect(removeStepHref(favourite, keptCarried(formData)));
  }
  if (!result.ok && result.status !== 404) return favouriteFailure(result);
  refresh();
  // Махнатата фирма излиза и от избраните за запитване; останалите си стоят.
  redirect(doneHref(DONE.removed, turn(), keptCarried(formData, formId(formData, "business"))));
}

/** Бележката и „само аз / двамата“. */
export async function changeFavouriteAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseChangeForm(formData);
  const auth = await writer();
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values: parsed.ok ? parsed.values : undefined };
  if (!parsed.ok) return parsed.state;

  const result = await changeFavourite(auth.token, parsed.wedding, parsed.favourite, parsed.change);
  if (!result.ok) {
    if (result.status === 404) {
      refresh();
      redirect(doneHref(DONE.missing, turn(), keptCarried(formData, formId(formData, "business"))));
    }
    return favouriteFailure(result, parsed.values);
  }
  refresh();
  // Станал скрит ред не остава отбелязан за общо запитване.
  const hidden = parsed.change.is_private ? formId(formData, "business") : null;
  redirect(doneHref(DONE.saved, turn(), { row: parsed.favourite, ...keptCarried(formData, hidden) }));
}
