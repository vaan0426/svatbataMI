import { t } from "@/i18n";

// Редът под всяка карта: чия е картата, с връзка за авторството, и какво научава сайтът, от
// който тя се зарежда. Доставчикът се назовава по адреса от настройката.

export function MapSource({ styleUrl }: { styleUrl: string }) {
  return (
    <p>
      {t("map.note.sourceStart")}{" "}
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
        {t("map.note.sourceName")}
        <span className="sr-only"> {t("map.note.newTab")}</span>
      </a>{" "}
      {t("map.note.sourceEnd", { host: new URL(styleUrl).host })}
    </p>
  );
}
