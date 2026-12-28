// Помощ за пробите на правилата: списък с файлове и пътят до src/.
import { readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

export const SRC = join(__dirname, "..");

/** Всички .ts/.tsx файлове в папка (без проби), с пътища спрямо src/ и с "/". */
export function sourceFiles(folder: string, options: { includeTests?: boolean } = {}): string[] {
  const root = join(SRC, folder);
  const out: string[] = [];
  const walk = (dir: string) => {
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of entries) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(name) && (options.includeTests || !/\.test\.(ts|tsx)$/.test(name))) {
        out.push(relative(SRC, full).split(sep).join("/"));
      }
    }
  };
  walk(root);
  return out.sort();
}
