// „next“ след вход: приема се само път в същия сайт, който започва с една "/".
// Отказва "//evil", "/\evil", "https://…", "javascript:…" и всичко с управляващи знаци.

const BASE = "http://svatbatami.invalid";

export function safeNext(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (value.length === 0 || value.length > 2048) return null;
  if (!value.startsWith("/")) return null;
  if (value.startsWith("//")) return null;
  if (value.includes("\\")) return null;
  // Управляващи знаци и интервали отпред (браузърите ги махат и така пропускат проверката).
  if (/[\u0000-\u001f\u007f]/.test(value)) return null;
  try {
    const url = new URL(value, BASE);
    if (url.origin !== BASE) return null;
    const path = `${url.pathname}${url.search}${url.hash}`;
    return path.startsWith("//") ? null : path;
  } catch {
    return null;
  }
}
