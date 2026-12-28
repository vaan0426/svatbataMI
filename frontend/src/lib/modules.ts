import { t } from "@/i18n";

// Дванайсетте модула на сайта: съкращение, цвят, цветът на буквите върху него и
// иконата (в moduleIcons.ts). Цветовете са същите като в backend/config/modules.py —
// пробата src/lib/modules.test.ts чете онзи файл и спира при всяко разминаване.
// Хората на сайта виждат името (moduleName), иконата и цвета; съкращението — само на /vizia.

export const MODULE_CODES = ["FE", "BE", "MG", "RES", "MUZ", "AG", "MAG", "FV", "PC", "AP", "KET", "CER"] as const;
export type ModuleCode = (typeof MODULE_CODES)[number];

/** Модулите на фирмите и на церемониите — не се ползват пряко един друг. */
export const FIRM_MODULES: readonly ModuleCode[] = ["RES", "MUZ", "AG", "MAG", "FV", "PC", "AP", "KET", "CER"];
/** Общите модули: всеки модул може да ползва техния код. */
export const SHARED_MODULES: readonly ModuleCode[] = ["BE", "MG"];

export const WHITE = "#FFFFFF";
/** Тъмният цвят за буквите и иконата върху бяло (CER) и за рамката му. */
export const INK = "#1F232B";

export interface ModuleInfo {
  code: ModuleCode;
  /** Папката на модула в src/modules/ — съкращението с малки букви. */
  folder: string;
  /** Цветът на модула, например "#D9660B". */
  color: string;
  /** Цветът на буквите и иконата върху цвета на модула. */
  onColor: string;
  /** Бял модул (CER): винаги с тъмна рамка. */
  bordered: boolean;
  /** Има ли име, което хората виждат на сайта (FE и BE нямат). */
  public: boolean;
}

const COLORS: Record<ModuleCode, string> = {
  FE: "#6D3FC4",
  BE: "#1F232B",
  MG: "#C62839",
  RES: "#D9660B",
  MUZ: "#1F5FBF",
  AG: "#1E8A4C",
  MAG: "#D6458B",
  FV: "#7A4A2B",
  PC: "#B88A00",
  AP: "#6B7280",
  KET: "#19A0C9",
  CER: "#FFFFFF",
};

export const MODULES: Record<ModuleCode, ModuleInfo> = Object.fromEntries(
  MODULE_CODES.map((code) => {
    const color = COLORS[code];
    const white = color.toUpperCase() === WHITE;
    return [
      code,
      {
        code,
        folder: code.toLowerCase(),
        color,
        onColor: white ? INK : WHITE,
        bordered: white,
        public: code !== "FE" && code !== "BE",
      } satisfies ModuleInfo,
    ];
  }),
) as Record<ModuleCode, ModuleInfo>;

export function isModuleCode(value: unknown): value is ModuleCode {
  return typeof value === "string" && (MODULE_CODES as readonly string[]).includes(value);
}

export function moduleInfo(code: ModuleCode): ModuleInfo {
  return MODULES[code];
}

/** Името на модула за хората: moduleName("RES") → „Ресторанти и зали“; FE и BE → null. */
export function moduleName(code: ModuleCode): string | null {
  if (code === "FE" || code === "BE") return null;
  return t(`modules.names.${code}`);
}

/** Вътрешното име (като в MODULES.md) — само за /vizia. */
export function moduleInternalName(code: ModuleCode): string {
  return t(`modules.internal.${code}`);
}

/** Името на цвета: „оранжево“ — само за /vizia. */
export function moduleColorName(code: ModuleCode): string {
  return t(`modules.colorNames.${code}`);
}
