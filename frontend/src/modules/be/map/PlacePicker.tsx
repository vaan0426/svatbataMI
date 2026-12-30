"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { t } from "@/i18n";
import type { PlaceReason, PlaceSource } from "@/lib/api/firmPage";
import { Button, cx, Icon } from "@/ui";

import { MapFrame } from "./MapFrame";
import { MapSource } from "./MapSource";
import { Mark } from "./Mark";
import { PIN_BOX, PinShape } from "./marks";
import { lngLat, placeOf, type Place } from "./mercator";
import { useStreetMap } from "./useStreetMap";
import { TOWN_ZOOM_EMPTY } from "./view";

// Полето за точката на фирмата върху картата, за формата на самата фирма. Слага се вътре в
// <form>, под адреса: двете скрити полета отиват с него и Server Action ги чете от FormData.
// Празно поле значи „няма точка“ — тогава сървърът пак взима мястото от адреса. Без карта
// полетата пазят каквото са получили. В пробния профил точката само се гледа и полета няма.
// Полето никога не зарежда страницата наново: във формата около него има написано.

/** От колко близо се гледа поставена точка. */
export const PICKER_ZOOM = 16;
/** За колко след първото докосване идва приближаването от двойно докосване. */
const DOUBLE_TAP_MS = 800;
/** Под тази разлика сървърът брои точката за непреместена (SAME_PLACE_DEGREES в places.py). */
const SAME_PLACE_DEGREES = 0.000002;

/** Кое чака екипа: нов адрес, само нов град (адресът е същият) или промяна без адрес. */
export type WaitingPlace = "address" | "town" | "noAddress";

export interface PlacePickerProps {
  /** Адресът на стила на картата: getEnv().mapStyleUrl от страницата на сървъра. */
  styleUrl: string;
  latitude: number | null;
  longitude: number | null;
  /** Избраният град: без точка картата се отваря край него. */
  town: { name: string; latitude: number; longitude: number };
  /** Пробният профил: само гледа. */
  disabled?: boolean;
  /** Имената на двете скрити полета. */
  names?: { latitude: string; longitude: string };
  /** Ако е подадено, под заглавието се казва откъде е точката. */
  source?: PlaceSource;
  /** Отказът на сървъра за точката, вече на български (t/errorMessage). */
  error?: string | null;
  /** Търси ли сървърът мястото по адреса; ако не — нищо не се обещава за адреса. */
  byAddress?: boolean;
  /** Защо сървърът няма място по адреса: при "no_number" се казва, че трябва улица и номер. */
  reason?: PlaceReason;
  /** Друга стойност след всеки успешен запис: полето започва наново и когато точката е същата. */
  saved?: unknown;
  /** Одобрена страница: при друг град досегашната точка стои, докато екипът го одобри. */
  afterCheck?: boolean;
  /** Чака нов адрес или град: точката тук е за него, а по адреса се търси чак след одобрението. */
  waiting?: WaitingPlace;
}

/** Две числа или нищо: половин място не е място. */
type Value = Place | null;

const valueOf = (latitude: number | null, longitude: number | null): Value =>
  typeof latitude === "number" && typeof longitude === "number" ? { latitude, longitude } : null;

/** Шест знака след точката (около 10 см) — колкото пази и сървърът. */
const rounded = (number: number) => Math.round(number * 1_000_000) / 1_000_000;

const samePlace = (first: Place, second: Place) =>
  Math.abs(first.latitude - second.latitude) <= SAME_PLACE_DEGREES &&
  Math.abs(first.longitude - second.longitude) <= SAME_PLACE_DEGREES;

/**
 * Направеното тук спрямо даденото от сървъра. `opened` — кой град е бил избран, когато полето е
 * започнало; `town` — кой, когато точката е сменена.
 */
interface State {
  given: string;
  saved: unknown;
  value: Value;
  changed: boolean;
  opened: string;
  town: string;
}

/** Накъде гледа картата: точката или, без нея, градът. */
function viewOf(latitude: number | null, longitude: number | null, townLatitude: number, townLongitude: number) {
  const saved = placeOf(latitude, longitude);
  return saved
    ? { center: lngLat(saved), zoom: PICKER_ZOOM }
    : { center: lngLat({ latitude: townLatitude, longitude: townLongitude }), zoom: TOWN_ZOOM_EMPTY };
}

export function PlacePicker({
  styleUrl,
  latitude,
  longitude,
  town,
  disabled = false,
  names = { latitude: "latitude", longitude: "longitude" },
  source,
  error,
  byAddress = true,
  reason = "",
  saved,
  afterCheck = false,
  waiting,
}: PlacePickerProps) {
  const given = `${latitude} ${longitude}`;
  const townKey = `${town.latitude} ${town.longitude}`;
  const fresh = (): State => ({
    given,
    saved,
    value: valueOf(latitude, longitude),
    changed: false,
    opened: townKey,
    town: townKey,
  });
  const [state, setState] = useState(fresh);
  // Сървърът е дал друго място (след запис): то заменя направеното тук.
  if (state.given !== given || state.saved !== saved) setState(fresh());
  const { value, changed } = state;
  const at = value ? placeOf(value.latitude, value.longitude) : null;

  const containerRef = useRef<HTMLDivElement>(null);
  const centerButton = useRef<HTMLButtonElement>(null);
  const errorId = useId();
  const current = useRef(state);
  /** Положението преди последното посочване — ако то се окаже начало на двойно. */
  const beforeClick = useRef<{ state: State; at: number } | null>(null);

  const { street, status, retry, needsReload } = useStreetMap(containerRef, {
    styleUrl,
    start: (map) => map.jumpTo(viewOf(latitude, longitude, town.latitude, town.longitude)),
  });

  useLayoutEffect(() => {
    current.current = state;
  });

  // След запис или друг град картата отива там; преместването на точката тук не я мести.
  useEffect(() => {
    const { value, changed, town: before } = current.current;
    // Поставена и още незаписана точка: картата остава при нея и при друг град.
    if (!street || (changed && value)) return;
    // Махната точка и точка от друг град (тя отпада със записа) не се гледат: тогава — градът.
    const gone = changed || before !== `${town.latitude} ${town.longitude}`;
    const view = viewOf(gone ? null : latitude, gone ? null : longitude, town.latitude, town.longitude);
    street.map.jumpTo(view);
  }, [street, latitude, longitude, town.latitude, town.longitude]);

  function put(place: Place) {
    const value = { latitude: rounded(place.latitude), longitude: rounded(place.longitude) };
    const kept = valueOf(latitude, longitude);
    // Записаната точка, върната на мястото си, не е нова: сървърът ще я махне при сменен адрес
    // или град, затова полето се връща както е започнало и не обещава, че ще се запише.
    if (kept && samePlace(kept, value)) setState((before) => ({ ...fresh(), opened: before.opened, town: before.opened }));
    else setState((before) => ({ ...before, value, changed: true, town: townKey }));
  }

  const ready = street !== null && status === "ready";
  // Без карта няма какво да се посочва или влачи.
  const canPoint = !disabled && status !== "failed";

  // Посочено място върху самата карта. Посочването на иглата не я мести. Двойното щракване
  // (и двойното докосване) само приближава.
  useEffect(() => {
    if (!street || status !== "ready" || disabled) return;
    const clicked = (event: { lngLat: { lat: number; lng: number }; originalEvent: MouseEvent }) => {
      if (event.originalEvent.detail > 1) return;
      const target = event.originalEvent.target;
      const onPin = target instanceof Element && target.closest("[data-map-pin]") !== null;
      beforeClick.current = onPin ? null : { state, at: Date.now() };
      if (!onPin) put({ latitude: event.lngLat.lat, longitude: event.lngLat.lng });
    };
    // Първото щракване от двойното вече е преместило точката: тя се връща.
    const undo = () => {
      if (beforeClick.current) setState(beforeClick.current.state);
      beforeClick.current = null;
    };
    // При двойно докосване второ щракване няма — личи по приближаването веднага след първото.
    const zoomed = (event: { originalEvent?: Event }) => {
      const before = beforeClick.current;
      if (before && event.originalEvent?.type === "touchend" && Date.now() - before.at < DOUBLE_TAP_MS) undo();
    };
    street.map.on("click", clicked);
    street.map.on("dblclick", undo);
    street.map.on("zoomstart", zoomed);
    return () => {
      street.map.off("click", clicked);
      street.map.off("dblclick", undo);
      street.map.off("zoomstart", zoomed);
    };
  });

  /** Изречението за сегашното положение: какво е направено тук или откъде е точката. */
  function said(): string {
    // Без номер в адреса мястото няма да дойде от него — казва се какво да се направи.
    const numberless = byAddress && reason === "no_number";
    if (numberless && canPoint && !value) return t("map.picker.needsNumber");
    if (changed && !value) {
      // Докато има нещо за одобрение, записът не търси нищо и досегашното остава.
      if (waiting) return t(`map.picker.removedWaiting.${byAddress ? waiting : "noAddress"}`);
      if (afterCheck && state.opened !== townKey) return t("map.picker.removedWaiting.noAddress");
      if (afterCheck) return t(`map.picker.removedApproved.${byAddress ? "address" : "byHand"}`);
      return t(byAddress ? "map.picker.removed" : "map.picker.byHand.removed");
    }
    if (changed) return t(state.town === townKey ? "map.picker.moved" : "map.picker.otherTown");
    if (value && state.town !== townKey) {
      if (waiting) return t("map.picker.townChangedAgain");
      return t(afterCheck ? "map.picker.townChangedLater" : "map.picker.townChanged");
    }
    if (source === undefined) return "";
    // Без карта или в пробния профил не се подканя за местене.
    if (!canPoint && !value) return t("map.picker.noPlace");
    if (!canPoint && source === "address") return t("map.picker.addressOnly");
    if (!canPoint && source === "manual") return t("map.picker.manualOnly");
    if (!source && !byAddress) return t("map.picker.byHand.none");
    if (!source && waiting) return t(`map.picker.waitsForCheck.${waiting}`);
    return t(`map.picker.bySource.${source || "none"}`);
  }

  function unavailable(): string {
    if (!needsReload) return t("map.picker.unavailable");
    return t(disabled ? "map.picker.reopen" : "map.picker.saveAndReopen");
  }

  return (
    <fieldset aria-describedby={error ? errorId : undefined} className="flex min-w-0 flex-col gap-2">
      <legend className="mb-1.5 text-13 font-bold text-muted">{t("map.picker.title")}</legend>
      {disabled ? (
        <p className="text-13 text-muted">{t("map.picker.readOnly")}</p>
      ) : byAddress ? (
        <p className="text-13 text-muted">{t("map.picker.privacy")}</p>
      ) : null}
      <p role="status" className="text-14 font-semibold empty:hidden">
        {said()}
      </p>
      {canPoint ? <p className="text-13 text-muted">{t("map.picker.hint")}</p> : null}

      <MapFrame
        containerRef={containerRef}
        status={status}
        label={t("map.picker.stage")}
        unavailable={unavailable()}
        onRetry={needsReload ? undefined : retry}
        className="h-80 sm:h-[360px]"
      >
        {ready && at ? (
          <Mark street={street} at={at} anchor="bottom" onMoved={disabled ? undefined : put}>
            <div
              data-map-pin=""
              role="img"
              aria-label={t("map.picker.pin")}
              // Влаченето с пръст мести иглата, а не страницата.
              className={cx(PIN_BOX, !disabled && "cursor-grab touch-none active:cursor-grabbing")}
            >
              <PinShape demo={source === "sample"}>
                <Icon name="place" className="size-6 text-main" />
              </PinShape>
            </div>
          </Mark>
        ) : null}
      </MapFrame>

      {disabled || !ready ? null : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Button
            ref={centerButton}
            variant="quiet"
            onClick={() => {
              const { lat, lng } = street.map.getCenter();
              put({ latitude: lat, longitude: lng });
            }}
          >
            {t("map.picker.center")}
          </Button>
          {value ? (
            <Button
              variant="link"
              onClick={() => {
                // Бутонът изчезва: фокусът не остава в нищото.
                centerButton.current?.focus();
                // Градът е сменен след поставянето: новата точка се поставя там.
                if (state.town !== townKey) street.map.jumpTo(viewOf(null, null, town.latitude, town.longitude));
                setState({ ...state, value: null, changed: true });
              }}
            >
              {t("map.picker.remove")}
            </Button>
          ) : null}
        </div>
      )}
      {error ? (
        <p id={errorId} role="alert" data-invalid tabIndex={-1} className="text-14 font-semibold text-error">
          {error}
        </p>
      ) : null}
      <div className="max-w-prose text-13 text-muted">
        <MapSource styleUrl={styleUrl} />
      </div>

      {disabled ? null : (
        <>
          <input type="hidden" name={names.latitude} value={value ? String(value.latitude) : ""} />
          <input type="hidden" name={names.longitude} value={value ? String(value.longitude) : ""} />
        </>
      )}
    </fieldset>
  );
}
