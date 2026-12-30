"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { t } from "@/i18n";
import {
  acceptInvitation,
  invitePartner,
  leaveWedding,
  listWeddings,
  removePartner,
  sendInvitationAgain,
  withdrawInvitation,
} from "@/lib/api";
import { formText, type FormState } from "@/lib/forms";
import { invitationPath, PARTNER_DONE, signInHref, type PartnerDone } from "@/lib/routes";
import { getAccessToken, getSession, signOut } from "@/lib/session";

import { pickWedding } from "../wedding/plan";

import { acceptFailure, partnerFailure } from "./failure";
import { coupleRole, doneHref } from "./view";

// Действията на поканата. Всяко проверява входа наново; пробният профил не стига до сървъра.
// Сватбата се взима от входа по общото правило (pickWedding), никога от формата. Кой какво може,
// решава сървърът. Връзката от поканата не се записва никъде.

type Auth = { token: string; wedding: number; refusal?: never } | { refusal: string };

/** Не се изнася: изнесена от файл с "use server" функция става адрес за браузъра. */
async function shownWedding(role: "owner" | "partner"): Promise<Auth> {
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) return { refusal: t("errors.signInNeeded") };
  if (session.isDemo) return { refusal: t("errors.demoReadOnly") };
  const list = await listWeddings(token);
  if (!list.ok) return { refusal: partnerFailure(list).message ?? t("errors.generic") };
  const picked = pickWedding(session.weddings, list.data.results);
  // Екранът е бил за друго положение (например достъпът междувременно е спрян).
  if (!picked || coupleRole(picked.me) !== role) return { refusal: t("partner.refusals.changed") };
  return { token, wedding: picked.wedding.id };
}

function finished(done: PartnerDone): never {
  // „Назад“ не бива да връща блока отпреди действието.
  refresh();
  redirect(doneHref(done));
}

export async function inviteAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = formText(formData, "email");
  const values = { email };
  const auth = await shownWedding("owner");
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal, values };
  if (!email) return { ok: false, message: t("errors.checkFields"), fieldErrors: { email: t("partner.invite.emailInvalid") }, values };
  const result = await invitePartner(auth.token, auth.wedding, email);
  if (!result.ok) return partnerFailure(result, values);
  finished(result.data.letter_sent ? PARTNER_DONE.invited : PARTNER_DONE.invitedNoLetter);
}

export async function inviteAgainAction(): Promise<FormState> {
  const auth = await shownWedding("owner");
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal };
  const result = await sendInvitationAgain(auth.token, auth.wedding);
  if (!result.ok) return partnerFailure(result);
  finished(PARTNER_DONE.again);
}

export async function withdrawAction(): Promise<FormState> {
  const auth = await shownWedding("owner");
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal };
  const result = await withdrawInvitation(auth.token, auth.wedding);
  if (!result.ok) return partnerFailure(result);
  finished(PARTNER_DONE.withdrawn);
}

export async function removeAction(): Promise<FormState> {
  const auth = await shownWedding("owner");
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal };
  const result = await removePartner(auth.token, auth.wedding);
  if (!result.ok) return partnerFailure(result);
  finished(PARTNER_DONE.removed);
}

export async function leaveAction(): Promise<FormState> {
  const auth = await shownWedding("partner");
  if (auth.refusal !== undefined) return { ok: false, message: auth.refusal };
  const result = await leaveWedding(auth.token, auth.wedding);
  if (!result.ok) return partnerFailure(result);
  finished(PARTNER_DONE.left);
}

/** „Приемете поканата“. Успехът води към чист адрес; негодна връзка — към нейната страница. */
export async function acceptAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const link = formText(formData, "link");
  const session = await getSession();
  const token = await getAccessToken();
  if (!session || !token) return { ok: false, message: t("errors.signInNeeded") };
  if (session.isDemo) return { ok: false, message: t("errors.demoReadOnly") };
  const result = await acceptInvitation(token, link);
  if (!result.ok) {
    if (result.status !== 404) return acceptFailure(result);
    refresh();
    redirect(invitationPath(link));
  }
  refresh();
  redirect(doneHref(PARTNER_DONE.joined));
}

/** „Излезте“ на страницата на поканата: после входът връща точно тук. */
export async function signOutForInvitationAction(formData: FormData): Promise<void> {
  const link = formText(formData, "link");
  await signOut();
  redirect(signInHref(invitationPath(link)));
}
