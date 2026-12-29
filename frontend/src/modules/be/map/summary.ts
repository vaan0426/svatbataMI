// Краткото описание в балончето: първото изречение или около 140 знака, срязани на дума.

export const SUMMARY_LENGTH = 140;
/** По-късо „изречение“ („Здравейте!“) не казва нищо — тогава се взима по-дълго начало. */
const SHORTEST_SENTENCE = 30;

// Край на изречение: знак, след него край на текста или празно и главна буква. Точка след
// една-три букви („гр.“, „ул.“, „св.“) е съкращение, не край.
const SENTENCE_END = /(?:[!?\u2026]|(?<!(?:^|[^\p{L}])\p{L}{1,3})\.)(?=$|\s+[\p{Lu}\u201e"])/gu;

export function shortDescription(text: string | null | undefined, max = SUMMARY_LENGTH): string {
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  for (const end of clean.matchAll(SENTENCE_END)) {
    const length = end.index + 1;
    if (length > max) break;
    if (length >= SHORTEST_SENTENCE || length === clean.length) return clean.slice(0, length);
  }
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max + 1);
  const space = cut.lastIndexOf(" ");
  const whole = space > 0 ? cut.slice(0, space) : clean.slice(0, max);
  return `${whole.replace(/[\s,.;:\u2013\u2014-]+$/u, "")}\u2026`;
}
