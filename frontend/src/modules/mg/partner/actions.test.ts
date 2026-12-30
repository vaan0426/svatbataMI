// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import { initialFormState } from "@/lib/forms";
import { invitationPath, routes, signInHref } from "@/lib/routes";

vi.mock("next/cache", () => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));
const api = vi.hoisted(() => ({
  listWeddings: vi.fn(),
  invitePartner: vi.fn(),
  sendInvitationAgain: vi.fn(),
  withdrawInvitation: vi.fn(),
  removePartner: vi.fn(),
  leaveWedding: vi.fn(),
  acceptInvitation: vi.fn(),
}));
vi.mock("@/lib/api", () => api);
const session = vi.hoisted(() => ({ getSession: vi.fn(), getAccessToken: vi.fn(), signOut: vi.fn() }));
vi.mock("@/lib/session", () => session);

import {
  acceptAction,
  inviteAction,
  leaveAction,
  removeAction,
  signOutForInvitationAction,
  withdrawAction,
} from "./actions";

const LINK = "b2".repeat(32);

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

function signedIn(role: "owner" | "partner" | "helper" = "owner", isDemo = false) {
  session.getSession.mockResolvedValue({ isDemo, weddings: [{ id: 7, my_role: role }] });
  session.getAccessToken.mockResolvedValue("access");
  api.listWeddings.mockResolvedValue({ ok: true, status: 200, data: { results: [{ id: 7, date: null }] } });
}

beforeEach(() => {
  for (const mock of Object.values(api)) mock.mockReset();
});

describe("поканата: действията", () => {
  it("покана: сватбата е от входа, не от формата; чист адрес след успех", async () => {
    signedIn();
    api.invitePartner.mockResolvedValue({ ok: true, status: 201, data: { letter_sent: true } });
    await expect(inviteAction(initialFormState, form({ email: "g@primer.bg", wedding: "99" }))).rejects.toThrow(
      `redirect:${routes.myWedding}?gotovo=pokaneno`,
    );
    expect(api.invitePartner).toHaveBeenCalledWith("access", 7, "g@primer.bg");
  });

  it("без писмо — друга бележка; отказът е наш текст", async () => {
    signedIn();
    api.invitePartner.mockResolvedValueOnce({ ok: true, status: 201, data: { letter_sent: false } });
    await expect(inviteAction(initialFormState, form({ email: "g@primer.bg" }))).rejects.toThrow("pokaneno-bez-pismo");
    api.invitePartner.mockResolvedValueOnce({ ok: false, status: 400, code: "own_address", message: "server text" });
    const state = await inviteAction(initialFormState, form({ email: "g@primer.bg" }));
    expect(state.message).toBe(t("partner.refusals.own_address"));
    expect(state.values).toEqual({ email: "g@primer.bg" });
  });

  it("остарял екран: отказът казва да се презареди, защото формата още е старата", async () => {
    signedIn();
    api.invitePartner.mockResolvedValueOnce({ ok: false, status: 403, code: "invitation_waiting" });
    const invited = await inviteAction(initialFormState, form({ email: "g@primer.bg" }));
    expect(invited.message).toBe(t("partner.refusals.invitation_waiting"));
    api.withdrawInvitation.mockResolvedValueOnce({ ok: false, status: 403, code: "invitation_not_waiting" });
    const withdrawn = await withdrawAction();
    expect(withdrawn.message).toBe(t("partner.refusals.changed"));
    for (const state of [invited, withdrawn]) expect(state.message).toContain("Презаредете страницата");
  });

  it("пробен профил и друга роля не стигат до сървъра", async () => {
    signedIn("owner", true);
    expect((await inviteAction(initialFormState, form({ email: "g@primer.bg" }))).message).toBe(t("errors.demoReadOnly"));
    signedIn("partner");
    expect((await withdrawAction()).message).toBe(t("partner.refusals.changed"));
    expect((await removeAction()).message).toBe(t("partner.refusals.changed"));
    signedIn("helper");
    expect((await leaveAction()).message).toBe(t("partner.refusals.changed"));
    expect(api.invitePartner).not.toHaveBeenCalled();
    expect(api.withdrawInvitation).not.toHaveBeenCalled();
    expect(api.removePartner).not.toHaveBeenCalled();
    expect(api.leaveWedding).not.toHaveBeenCalled();
  });

  it("напускане", async () => {
    signedIn("partner");
    api.leaveWedding.mockResolvedValue({ ok: true, status: 204, data: null });
    await expect(leaveAction()).rejects.toThrow("gotovo=napusnato");
  });

  it("приемане: чист адрес; негодна връзка — към нейната страница; отказ — текст", async () => {
    signedIn();
    api.acceptInvitation.mockResolvedValueOnce({ ok: true, status: 200, data: { wedding: 7 } });
    await expect(acceptAction(initialFormState, form({ link: LINK }))).rejects.toThrow(
      `redirect:${routes.myWedding}?gotovo=zaedno`,
    );
    api.acceptInvitation.mockResolvedValueOnce({ ok: false, status: 404 });
    await expect(acceptAction(initialFormState, form({ link: LINK }))).rejects.toThrow(`redirect:${invitationPath(LINK)}`);
    api.acceptInvitation.mockResolvedValueOnce({ ok: false, status: 403, code: "own_wedding_has_partner" });
    expect((await acceptAction(initialFormState, form({ link: LINK }))).message).toBe(
      t("partner.page.blocked.own_wedding_has_partner"),
    );
  });

  it("„Излезте“ от страницата на поканата: после вход точно за нея", async () => {
    await expect(signOutForInvitationAction(form({ link: LINK }))).rejects.toThrow(
      `redirect:${signInHref(invitationPath(LINK))}`,
    );
    expect(session.signOut).toHaveBeenCalled();
  });
});
