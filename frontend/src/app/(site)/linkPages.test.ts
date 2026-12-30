// @vitest-environment node
// Страниците от писмата: ключът е в адреса.
import { describe, expect, it, vi } from "vitest";

vi.mock("@/modules/be/auth/AuthScreens", () => ({ VerifyEmailScreen: () => null, ResetPasswordScreen: () => null }));

vi.mock("@/modules/mg/partner/InvitationScreen", () => ({ InvitationScreen: () => null }));

import { metadata as reset } from "./reset-password/page";
import { metadata as verify } from "./verify-email/page";
import { metadata as invitation } from "./zaedno/[klyuch]/page";

describe("страниците от писмата", () => {
  it.each([
    ["verify-email", verify],
    ["reset-password", reset],
    ["zaedno", invitation],
  ])("%s: ключът не отива към други сайтове, а формата работи и без JavaScript", (_name, metadata) => {
    // „no-referrer“ праща Origin: null и обикновената форма се отказва.
    expect(metadata.referrer).toBe("same-origin");
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});
