import "server-only";

import { api } from "./client";

// Поканата към другия от двойката (модул MG; backend/apps/weddings/partner_views.py). Връзката от
// поканата пътува само в тялото на заявката — никога в адреса към сървъра. Отговорите не се пазят.

export interface PartnerPerson {
  /** "" — профилът няма написано име. */
  name: string;
  email: string;
}

export interface PartnerOfMine extends PartnerPerson {
  since: string;
}

export interface WaitingInvitation {
  email: string;
  created_at: string;
  expires_at: string;
  /** null — изтекла. */
  link: string | null;
}

/** Какво вижда собственикът. "ended" — поканата е била приета, но другият вече няма достъп. */
export interface OwnerPartnerState {
  state: "none" | "waiting" | "expired" | "joined" | "ended";
  invitation: WaitingInvitation | null;
  partner: PartnerOfMine | null;
  sends_left: number;
  days: number;
  blocked: "" | "wedding_passed" | "partner_elsewhere";
}

/** Какво вижда другият от двойката. */
export interface JoinedPartnerState {
  state: "joined";
  owner: PartnerPerson;
  since: string;
}

export type InvitationBlock =
  | ""
  | "partner_elsewhere"
  | "own_wedding_has_partner"
  | "own_wedding_has_firms"
  | "already_in_wedding";

/** Страницата на връзката. Преди "ready" нищо за сватбата. */
export type InvitationLook =
  | { state: "sign_in" | "own" | "business" | "not_confirmed" | "other_address" }
  | {
      state: "ready";
      inviter: PartnerPerson;
      wedding: { title: string; date: string | null };
      expires_at: string;
      own_wedding: { title: string } | null;
      blocked: InvitationBlock;
    };

const wedding = (id: number) => `/api/weddings/${encodeURIComponent(String(id))}/partner/`;

export function getOwnerPartner(token: string, id: number) {
  return api<OwnerPartnerState>({ path: wedding(id), token });
}

export function getJoinedPartner(token: string, id: number) {
  return api<JoinedPartnerState>({ path: wedding(id), token });
}

export function invitePartner(token: string, id: number, email: string) {
  return api<OwnerPartnerState & { letter_sent: boolean }>({
    method: "POST",
    path: `${wedding(id)}invitation/`,
    token,
    body: { email },
  });
}

export function sendInvitationAgain(token: string, id: number) {
  return api<OwnerPartnerState>({ method: "POST", path: `${wedding(id)}invitation/again/`, token });
}

export function withdrawInvitation(token: string, id: number) {
  return api<null>({ method: "DELETE", path: `${wedding(id)}invitation/`, token });
}

export function removePartner(token: string, id: number) {
  return api<null>({ method: "DELETE", path: wedding(id), token });
}

export function leaveWedding(token: string, id: number) {
  return api<null>({ method: "POST", path: `${wedding(id)}leave/`, token });
}

/** token = null — без вход. */
export function lookAtInvitation(token: string | null, link: string) {
  return api<InvitationLook>({ method: "POST", path: "/api/partner-invitations/look/", token, body: { token: link } });
}

export function acceptInvitation(token: string, link: string) {
  return api<{ wedding: number }>({ method: "POST", path: "/api/partner-invitations/accept/", token, body: { token: link } });
}

/** Връзката на поканата, която чака този човек; null — няма. */
export function getMyInvitation(token: string) {
  return api<{ token: string | null }>({ path: "/api/partner-invitations/mine/", token });
}
