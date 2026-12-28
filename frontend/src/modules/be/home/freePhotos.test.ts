// @vitest-environment node
// Свободните снимки: файлът, размерът в кода и редът в README.md трябва да са едно и също.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { SRC } from "@/test/files";

import { FREE_PHOTOS, freePhoto, type FreePhotoName } from "./freePhotos";

const PUBLIC = join(SRC, "..", "public");
const FOLDER = join(PUBLIC, "photos", "free");

/** Широчината и височината от заглавната част на .jpg файла. */
function jpegSize(file: string): { width: number; height: number } {
  const data = readFileSync(file);
  let at = 2;
  while (at < data.length) {
    const marker = data.readUInt16BE(at);
    if (marker >= 0xffc0 && marker <= 0xffc3) return { height: data.readUInt16BE(at + 5), width: data.readUInt16BE(at + 7) };
    at += 2 + data.readUInt16BE(at + 2);
  }
  throw new Error(file);
}

describe("свободните снимки", () => {
  const names = Object.keys(FREE_PHOTOS) as FreePhotoName[];

  it("размерът в кода е истинският — мястото се пази вярно и страницата не подскача", () => {
    for (const name of names) {
      const { src, width, height } = FREE_PHOTOS[name];
      expect(jpegSize(join(PUBLIC, src)), src).toEqual({ width, height });
    }
  });

  it("всяка има свое описание на български", () => {
    const texts = names.map((name) => freePhoto(name).alt);
    for (const text of texts) expect(text).toMatch(/^[А-Я][^a-z]{15,}$/);
    expect(new Set(texts).size).toBe(names.length);
  });

  it("всеки файл в папката се ползва и е описан в README.md с номер и лиценз", () => {
    const readme = readFileSync(join(FOLDER, "README.md"), "utf8");
    expect(readme).toContain("CC0");
    const files = readdirSync(FOLDER).filter((file) => file !== "README.md");
    expect(files.sort()).toEqual(names.map((name) => FREE_PHOTOS[name].src.split("/").at(-1)).sort());
    for (const file of files) {
      expect(file).toMatch(/^[a-z-]+\.jpg$/);
      expect(readme, file).toMatch(new RegExp(`\`${file.replace(".", "\\.")}\` \\| [A-Z0-9]{10} \\| https://stocksnap\\.io/`));
    }
  });
});
