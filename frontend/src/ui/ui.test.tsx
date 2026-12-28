import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";

import { Button } from "./Button";
import { Checkbox } from "./Checkbox";
import { ComingHint, ComingSoon } from "./ComingSoon";
import { DemoMark } from "./Demo";
import { ErrorState } from "./ErrorState";
import { Field } from "./Field";
import { Input } from "./Input";
import { ModuleSign } from "./ModuleSign";
import { Notice } from "./Notice";
import { pageCount, pageWindow, Pagination } from "./Pagination";
import { PasswordInput } from "./PasswordInput";
import { PlanMark } from "./PlanMark";
import { RadioCards } from "./RadioCards";
import { Select } from "./Select";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

describe("Button", () => {
  it("loading: спрян, aria-busy и текст за четците", async () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Изпрати
      </Button>,
    );
    const button = screen.getByRole("button", { name: /Изпрати/ });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toHaveTextContent(t("common.loading"));
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("по подразбиране type=button", () => {
    render(<Button>Да</Button>);
    expect(screen.getByRole("button")).toHaveAttribute("type", "button");
  });
});

describe("Field", () => {
  it("етикет, подсказка и грешка — вързани с aria-describedby", () => {
    render(
      <Field label="Имейл" hint="Ще ви пишем само за входа." error="Напишете истински имейл.">
        <Input name="email" type="email" />
      </Field>,
    );
    const input = screen.getByLabelText("Имейл");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("Ще ви пишем само за входа. Напишете истински имейл.");
  });

  it("без грешка няма aria-invalid", () => {
    render(
      <Field label="Име">
        <Input name="first_name" />
      </Field>,
    );
    expect(screen.getByLabelText("Име")).not.toHaveAttribute("aria-invalid");
  });
});

describe("PasswordInput", () => {
  it("показва и скрива паролата", async () => {
    render(
      <Field label="Парола">
        <PasswordInput name="password" />
      </Field>,
    );
    const input = screen.getByLabelText("Парола");
    expect(input).toHaveAttribute("type", "password");
    await userEvent.click(screen.getByRole("button", { name: t("common.showPassword") }));
    expect(input).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: t("common.hidePassword") })).toHaveAttribute("aria-pressed", "true");
  });
});

describe("Checkbox и RadioCards", () => {
  it("отметката има етикет и грешка", () => {
    render(<Checkbox name="accept_terms" label="Приемам условията" error="Приемете условията." />);
    const box = screen.getByRole("checkbox", { name: "Приемам условията" });
    expect(box).toHaveAccessibleDescription("Приемете условията.");
  });

  it("радио карти — избор с клавиатурата", async () => {
    render(
      <RadioCards
        name="account_kind"
        legend="Вид профил"
        defaultValue="personal"
        options={[
          { value: "personal", label: "За сватба" },
          { value: "business", label: "За фирма" },
        ]}
      />,
    );
    expect(screen.getByRole("radio", { name: "За сватба" })).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: "За фирма" }));
    expect(screen.getByRole("radio", { name: "За фирма" })).toBeChecked();
    expect(screen.getByRole("group", { name: "Вид профил" })).toBeInTheDocument();
  });
});

describe("ModuleSign", () => {
  it("бялото CER е с тъмна рамка и икона", () => {
    const { container } = render(<ModuleSign code="CER" />);
    const tile = container.firstElementChild as HTMLElement;
    expect(tile.style.backgroundColor).toBe("rgb(255, 255, 255)");
    expect(tile.style.borderColor).toBe("rgb(31, 35, 43)");
    expect(tile.style.color).toBe("rgb(31, 35, 43)");
  });

  it("съкращението се показва само с showCode", () => {
    const { rerender } = render(<ModuleSign code="RES" labelled />);
    expect(screen.queryByText("RES")).toBeNull();
    expect(screen.getByRole("img", { name: "Ресторанти и зали" })).toBeInTheDocument();
    rerender(<ModuleSign code="RES" showCode />);
    expect(screen.getByText("RES")).toBeInTheDocument();
  });
});

describe("PlanMark, ComingSoon, DemoMark", () => {
  it("трите вида", () => {
    render(
      <>
        <PlanMark kind="free" />
        <PlanMark kind="paid" />
        <PlanMark kind="locked" />
      </>,
    );
    expect(screen.getByText(t("plan.free"))).toBeInTheDocument();
    expect(screen.getByText(t("plan.paid"))).toBeInTheDocument();
    expect(screen.getByText(t("plan.locked"))).toBeInTheDocument();
  });

  it("„Предстои“ с името на модула и без бутон", () => {
    render(<ComingSoon module="MG" />);
    expect(screen.getByText(t("states.coming"))).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Моята сватба" })).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("„Примерна фирма“", () => {
    render(<DemoMark />);
    expect(screen.getByText("Примерна фирма")).toBeInTheDocument();
  });
});

describe("Pagination", () => {
  it("броят страници и прозорецът", () => {
    expect(pageCount(0)).toBe(1);
    expect(pageCount(41)).toBe(3);
    expect(pageWindow(5, 12)).toEqual([1, null, 4, 5, 6, null, 12]);
    expect(pageWindow(1, 3)).toEqual([1, 2, 3]);
  });

  it("връзки и текущата страница", () => {
    render(<Pagination page={2} totalPages={3} hrefFor={(p) => `/tarsene?page=${p}`} />);
    expect(screen.getByRole("navigation", { name: t("nav.pagination.label") })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("nav.pagination.next") })).toHaveAttribute("href", "/tarsene?page=3");
    expect(screen.getByText(t("nav.pagination.current", { page: 2, total: 3 }))).toBeInTheDocument();
  });

  it("една страница — нищо", () => {
    const { container } = render(<Pagination page={1} totalPages={1} hrefFor={() => "/"} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("рамката на полетата (по-тъмна, поне 3:1)", () => {
  it("поле, падащ списък, неизбрана карта за избор и номер на страница ползват line-control", () => {
    render(
      <>
        <Field label="Име">
          <Input name="a" />
        </Field>
        <Field label="Град">
          <Select name="b" options={[{ value: "x", label: "X" }]} />
        </Field>
        <RadioCards name="c" legend="Вид" options={[{ value: "p", label: "П" }]} />
        <Pagination page={1} totalPages={3} hrefFor={(p) => `/?p=${p}`} />
      </>,
    );
    expect(screen.getByRole("textbox").className).toContain("border-line-control");
    expect(screen.getByRole("combobox").className).toContain("border-line-control");
    expect(screen.getByRole("radio").closest("label")?.className).toContain("border-line-control");
    expect(screen.getByRole("link", { name: t("nav.pagination.page", { page: 2 }) }).className).toContain("border-line-control");
    expect(document.body.innerHTML).not.toContain("border-line-strong");
  });
});

describe("грешки и фокус", () => {
  it("червената бележка може да получи фокус от кода, без да влиза в реда на Tab", () => {
    render(<Notice tone="error">Грешка</Notice>);
    expect(screen.getByRole("alert")).toHaveAttribute("tabindex", "-1");
  });

  it("група радио бутони с грешка: всеки бутон носи текста на грешката", () => {
    render(<RadioCards name="r" legend="Вид" error="Изберете." options={[{ value: "a", label: "А" }, { value: "b", label: "Б" }]} />);
    for (const radio of screen.getAllByRole("radio")) {
      expect(radio).toHaveAccessibleDescription("Изберете.");
      expect(radio).toHaveAttribute("data-invalid");
    }
  });
});

describe("заглавия", () => {
  it("ComingSoon: h2 по подразбиране, h3 вътре в раздел", () => {
    const { unmount } = render(<ComingSoon module="MG" title="Гости" />);
    expect(screen.getByRole("heading", { level: 2, name: "Гости" })).toBeInTheDocument();
    unmount();
    render(<ComingSoon module="MG" title="Гости" headingLevel={3} />);
    expect(screen.getByRole("heading", { level: 3, name: "Гости" })).toBeInTheDocument();
  });

  it("ErrorState като цяла страница има h1", () => {
    render(<ErrorState titleAs="h1" onRetry={() => {}} />);
    expect(screen.getByRole("heading", { level: 1, name: t("states.error") })).toBeInTheDocument();
  });

  it("ComingHint: малкото „(предстои)“", () => {
    render(<ComingHint />);
    expect(screen.getByText("(предстои)")).toBeInTheDocument();
  });
});

describe("страниците за грешка", () => {
  it("публичната и след вход имат заглавие h1", async () => {
    const { default: SiteError } = await import("@/app/(site)/error");
    const { default: AccountError } = await import("@/app/(account)/error");
    for (const Page of [SiteError, AccountError]) {
      const { unmount } = render(<Page error={null} retry={() => {}} />);
      expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
      unmount();
    }
  });
});
