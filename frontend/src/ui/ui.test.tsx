import { readFileSync } from "node:fs";
import { join } from "node:path";

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { t } from "@/i18n";

import { Button } from "./Button";
import { Checkbox } from "./Checkbox";
import { Chip } from "./Chip";
import { ComingHint, ComingSoon } from "./ComingSoon";
import { DemoMark } from "./Demo";
import { EmptyState } from "./EmptyState";
import { ErrorState } from "./ErrorState";
import { Field } from "./Field";
import { Input } from "./Input";
import { Logo, MAKER_SIGN } from "./Logo";
import { ModuleSign } from "./ModuleSign";
import { Notice } from "./Notice";
import { PageHeader } from "./PageHeader";
import { pageCount, pageWindow, Pagination } from "./Pagination";
import { PasswordInput } from "./PasswordInput";
import { Petals } from "./Petals";
import { PlanMark } from "./PlanMark";
import { Polaroid } from "./Polaroid";
import { RadioCards } from "./RadioCards";
import { Rose, RoseBranch, RoseCorner, RoseSprig } from "./Roses";
import { SectionHeading } from "./SectionHeading";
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
    render(<ComingSoon module="MG" sign="guests" />);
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

describe("избраното е светло, с рамка в акцента", () => {
  it("чип и номер на страница: подложка, по-дебела рамка и букви в акцента", () => {
    render(
      <>
        <Chip selected>Избран</Chip>
        <Chip>Друг</Chip>
        <Pagination page={2} totalPages={3} hrefFor={(p) => `/?p=${p}`} />
      </>,
    );
    const current = document.querySelector('[aria-current="page"]') as HTMLElement;
    for (const element of [screen.getByText("Избран"), current]) {
      expect(element.className.split(" ")).toEqual(expect.arrayContaining(["border-2", "border-main", "bg-tint", "text-main"]));
    }
    expect(screen.getByText("Друг").className.split(" ")).not.toContain("border-2");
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
    const { unmount } = render(<ComingSoon module="MG" sign="guests" title="Гости" />);
    expect(screen.getByRole("heading", { level: 2, name: "Гости" })).toBeInTheDocument();
    unmount();
    render(<ComingSoon module="MG" sign="guests" title="Гости" headingLevel={3} />);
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

describe("марката и повърхностите при тема по роля", () => {
  it("логото ползва само --color-brand, за да не се сменя с темата", () => {
    const { container } = render(<Logo />);
    const word = screen.getByText("svatbata", { exact: false, selector: "span.font-display" });
    expect(word.className.split(" ")).toContain("text-brand");
    // Двете халки ги няма: пред името стои знакът и в логото няма друга рисунка.
    expect(container.querySelector("svg")).toBeNull();
    expect(container.innerHTML).not.toMatch(/(text|stroke|fill)-main/);
  });

  it("пред името стои знакът XORA CORE — цял и квадратен, без подложка, изрязване и заобляне", () => {
    render(<Logo href={null} />);
    const sign = screen.getByAltText(t("brand.makerSign"));
    expect(decodeURIComponent(sign.getAttribute("src") ?? "")).toContain(MAKER_SIGN.src);
    expect(sign.getAttribute("width")).toBe(sign.getAttribute("height"));
    const classes = sign.className.split(" ");
    expect(classes).toContain("aspect-square");
    expect(classes).toContain("object-contain");
    // Нищо, което реже, заобля, засенчва, преоцветява или слага фон под картинката.
    expect(classes.filter((name) => /^(rounded|object-cover|shadow|opacity|grayscale|invert|mix-blend|bg-)/.test(name))).toEqual([]);
    // Знакът е преди името, не под него.
    const word = screen.getByText("svatbata", { exact: false, selector: "span.font-display" });
    expect(sign.compareDocumentPosition(word) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect((sign.parentElement?.className ?? "").split(" ")).not.toContain("flex-col");
    // Работното заглавие не стои при името.
    expect(screen.queryByText(t("brand.tagline"))).toBeNull();
  });

  it("файлът на знака е квадрат с прозрачен фон", () => {
    const file = readFileSync(join(process.cwd(), "public", MAKER_SIGN.src));
    // PNG: широчината и височината са в първия блок (IHDR), от 16-ия байт; 25-ият казва вида на цвета.
    expect(file.subarray(1, 4).toString("latin1")).toBe("PNG");
    expect(file.readUInt32BE(16)).toBe(MAKER_SIGN.size);
    expect(file.readUInt32BE(20)).toBe(MAKER_SIGN.size);
    // 6 = цвят с прозрачност: без нея черният фон би се върнал.
    expect(file.readUInt8(25)).toBe(6);
  });

  it("без знака остава само името", () => {
    render(<Logo href={null} withSign={false} />);
    expect(screen.queryByAltText(t("brand.makerSign"))).toBeNull();
  });

  it("полето е бяло, а не в оцветения цвят на страницата (иначе изглежда спряно)", () => {
    render(<Input aria-label="Име" />);
    const classes = screen.getByRole("textbox").className.split(" ");
    expect(classes).toContain("bg-surface");
    expect(classes).not.toContain("bg-page");
  });

  it("текущата страница не изглежда по-слаба от останалите", () => {
    render(<Pagination page={1} totalPages={3} hrefFor={(p) => `/tarsene?page=${p}`} />);
    const current = screen.getByText("1", { selector: "span[aria-hidden]" }).parentElement as HTMLElement;
    const other = screen.getByText("2", { selector: "span[aria-hidden]" }).parentElement as HTMLElement;
    const weight = (element: HTMLElement) => element.className.split(" ").find((name) => /^font-/.test(name));
    expect(weight(other)).toBe(weight(current));
  });
});

describe("визия „Романтика“: бутони и бележки", () => {
  it("главният бутон е златен, вторият — плътен в акцента; и двата са със заоблени краища", () => {
    render(
      <>
        <Button>Търсете</Button>
        <Button variant="accent">Вижте</Button>
      </>,
    );
    const main = screen.getByRole("button", { name: "Търсете" }).className.split(" ");
    const second = screen.getByRole("button", { name: "Вижте" }).className.split(" ");
    expect(main).toEqual(expect.arrayContaining(["bg-gold", "text-ink", "rounded-full"]));
    expect(second).toEqual(expect.arrayContaining(["bg-main", "text-surface", "rounded-full"]));
  });

  it("всяка бележка има икона, която четците не чуват", () => {
    for (const tone of ["info", "success", "warning", "error"] as const) {
      const { container, unmount } = render(<Notice tone={tone}>Текст</Notice>);
      expect(container.querySelectorAll('svg[aria-hidden="true"]'), tone).toHaveLength(1);
      expect(screen.getByRole(tone === "error" ? "alert" : "status")).toHaveTextContent(/^Текст$/);
      unmount();
    }
  });
});

describe("визия „Романтика“: украсата", () => {
  it("розите, клонките и листенцата не се четат и не пречат на натискането", () => {
    const { container } = render(
      <>
        <Rose />
        <RoseSprig />
        <RoseBranch flip />
        <RoseCorner />
        <Petals />
      </>,
    );
    expect(container.children).toHaveLength(5);
    for (const element of container.children) expect(element).toHaveAttribute("aria-hidden", "true");
    expect(container.children[3]).toHaveClass("pointer-events-none");
    expect(container.children[4]).toHaveClass("pointer-events-none");
  });

  it("шест листенца, а с many — дванайсет", () => {
    const { container, rerender } = render(<Petals />);
    expect(container.querySelectorAll("svg")).toHaveLength(6);
    rerender(<Petals many />);
    expect(container.querySelectorAll("svg")).toHaveLength(12);
  });

  it("рамката „полароид“: надписът описва снимката вътре", () => {
    render(
      <Polaroid caption="Елена и Георги">
        <Rose />
      </Polaroid>,
    );
    expect(screen.getByRole("figure")).toHaveTextContent("Елена и Георги");
  });

  it("заглавие на раздел: h2 или h3, с id и клонка по желание", () => {
    const { container, rerender } = render(<SectionHeading id="a" title="Видове" lead="Увод" accent="Наздраве" />);
    expect(screen.getByRole("heading", { level: 2, name: "Видове" })).toHaveAttribute("id", "a");
    expect(container.querySelectorAll("svg")).toHaveLength(1);
    rerender(<SectionHeading title="Видове" as="h3" align="center" ornament={false} />);
    expect(screen.getByRole("heading", { level: 3, name: "Видове" })).toBeInTheDocument();
    expect(container.querySelector("svg")).toBeNull();
  });

  it("заглавие на страница и празно състояние: един h1, а клонката е само украса", () => {
    const { container } = render(
      <>
        <PageHeader title="Търсене" lead="Увод" />
        <EmptyState title="Няма нищо" />
      </>,
    );
    expect(screen.getAllByRole("heading")).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1, name: "Търсене" })).toBeInTheDocument();
    expect(screen.getByText("Няма нищо")).toBeInTheDocument();
    for (const drawing of container.querySelectorAll("svg")) expect(drawing).toHaveAttribute("aria-hidden", "true");
  });
});
