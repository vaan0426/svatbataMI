// Запис в речника с две форми — за едно и за много: plural("{count} гост", "{count} гости").
// Чете се с tn("area.key", брой). В българския „едно“ е само 1; 0, 2, 21 … са „много“.

export interface Plural {
  readonly __plural: true;
  readonly one: string;
  readonly other: string;
}

export function plural(one: string, other: string): Plural {
  return { __plural: true, one, other };
}

export function isPlural(value: unknown): value is Plural {
  return typeof value === "object" && value !== null && (value as { __plural?: unknown }).__plural === true;
}
