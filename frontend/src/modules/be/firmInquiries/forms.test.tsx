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
const offers = vi.hoisted(() => ({ saveOfferAction: vi.fn() }));
vi.mock("./offerActions", () => offers);

import { OfferForm } from "./OfferForm";
import { formValues } from "./offer";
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

describe("бележката „още не може да се изпрати“", () => {
  const checked = (initialErrors: Record<string, string>) => (
    <OfferForm
      firm={5}
      inquiry={9}
      mode="change"
      currency="EUR"
      initial={formValues(null, null, "2026-12-29")}
      initialErrors={initialErrors}
      wished={null}
      today="2026-12-29"
      cancelHref="/x"
    />
  );
  const note = () => screen.queryByText(t("firmInquiries.offer.form.check"));

  it("стои, докато формата не е изпратена, и изчезва след успешно записване", async () => {
    offers.saveOfferAction.mockImplementation(async (): Promise<FormState> => ({
      ok: true,
      message: t("firmInquiries.offer.form.saved"),
    }));
    render(checked({ final_price: t("firmInquiries.offer.invalid.priceRequired") }));
    expect(note()).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: t("firmInquiries.offer.form.save") }));
    });
    expect(screen.getByRole("status")).toHaveTextContent(t("firmInquiries.offer.form.saved"));
    expect(note()).toBeNull();
    expect(document.querySelector('[aria-invalid="true"]')).toBeNull();
  });

  it("нищо не липсва → няма бележка, дори да е поискана проверка", () => {
    render(checked({}));
    expect(note()).toBeNull();
  });
});

describe("формата на офертата", () => {
  const empty = () => (
    <OfferForm
      firm={5}
      inquiry={9}
      mode="create"
      currency="EUR"
      initial={formValues(null, null, "2026-12-29")}
      wished={null}
      today="2026-12-29"
      cancelHref="/x"
    />
  );
  const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;

  it("след грешка написаното остава, грешката е при полето и фокусът отива там", async () => {
    offers.saveOfferAction.mockImplementation(async (_prev: FormState, data: FormData): Promise<FormState> => ({
      ok: false,
      message: t("errors.checkFields"),
      fieldErrors: { final_price: t("firmInquiries.offer.invalid.money") },
      values: Object.fromEntries([...data.entries()].map(([key, value]) => [key, String(value)])),
    }));
    render(empty());
    const price = field(t("firmInquiries.offer.form.finalPrice"));
    fireEvent.change(price, { target: { value: "abc" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: t("firmInquiries.offer.form.next") }));
    });
    expect(price.value).toBe("abc");
    expect(price).toHaveAttribute("aria-invalid", "true");
    expect(price).toHaveFocus();
    // Натиснатият бутон стига до действието.
    const sent = offers.saveOfferAction.mock.calls[0]![1] as FormData;
    expect([sent.get("then"), sent.get("mode")]).toEqual(["preview", "create"]);
  });

  it("избраният ден се чете на български под надписа", async () => {
    render(empty());
    const until = field(t("firmInquiries.offer.fields.validUntil"));
    fireEvent.change(until, { target: { value: "2027-03-01" } });
    expect(until).toHaveAccessibleDescription(expect.stringContaining("1 март"));
  });

  it("след запазване бележката взима фокуса", async () => {
    offers.saveOfferAction.mockImplementation(async (): Promise<FormState> => ({ ok: true, message: t("firmInquiries.offer.form.saved") }));
    render(empty());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: t("firmInquiries.offer.form.save") }));
    });
    expect(screen.getByRole("status")).toHaveFocus();
  });
});
