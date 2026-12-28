import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";
import type { FormState } from "@/lib/forms";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const actions = vi.hoisted(() => ({ sendReplyAction: vi.fn(), declineInquiryAction: vi.fn() }));
vi.mock("./actions", () => actions);

import { ReplyForm } from "./ReplyForm";

const box = () => screen.getByRole("textbox", { name: t("firmInquiries.reply.label") }) as HTMLTextAreaElement;

async function send(text: string) {
  fireEvent.change(box(), { target: { value: text } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: t("firmInquiries.reply.submit") }));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("формата за отговор", () => {
  it("след грешка написаното остава, грешката е вързана с полето и фокусът отива там", async () => {
    actions.sendReplyAction.mockImplementation(async (): Promise<FormState> => ({
      ok: false,
      message: t("errors.checkFields"),
      fieldErrors: { text: t("firmInquiries.reply.tooLong") },
      values: { text: "Дълъг отговор" },
    }));
    render(<ReplyForm firm={5} inquiry={9} />);
    await send("Дълъг отговор");
    expect(box().value).toBe("Дълъг отговор");
    expect(box()).toHaveAttribute("aria-invalid", "true");
    expect(box()).toHaveAccessibleDescription(expect.stringContaining(t("firmInquiries.reply.tooLong")));
    expect(box()).toHaveFocus();
  });

  it("след изпращане полето е празно, а бележката взима фокуса", async () => {
    actions.sendReplyAction.mockImplementation(async (): Promise<FormState> => ({ ok: true, message: t("firmInquiries.reply.sent") }));
    render(<ReplyForm firm={5} inquiry={9} />);
    await send("Свободни сме.");
    expect(box().value).toBe("");
    expect(screen.getByRole("status")).toHaveTextContent(t("firmInquiries.reply.sent"));
    expect(screen.getByRole("status")).toHaveFocus();
  });
});
