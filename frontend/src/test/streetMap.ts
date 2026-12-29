import { worldPoint, type Box } from "@/modules/be/map/mercator";

// Заместител на библиотеката на картата за пробите (jsdom няма WebGL). Пази камерата, смята
// местата като истинската, слага значките в страницата и праща същите събития. Ползва се с
// vi.mock("./maplibre", () => import("@/test/streetMap")) — имената са като на вратата.

type Listener = (event: Record<string, unknown>) => void;
type LngLat = [number, number];
interface Padding {
  top: number;
  bottom: number;
  left: number;
  right: number;
}
interface CameraOptions {
  center?: LngLat;
  zoom?: number;
  offset?: [number, number];
  animate?: boolean;
  freezeElevation?: boolean;
}

/** Какво да прави заместителят; връща се в начално положение с reset(). */
export const fake = {
  maps: [] as FakeMap[],
  /** Как отговаря доставчикът на стила. */
  style: "load" as "load" | "error" | "silent",
  /** Браузърът не може да чертае (няма WebGL). */
  failCreate: false,
  /** Размерът на картата в пиксели. */
  width: 960,
  height: 632,
  reset() {
    this.maps = [];
    this.style = "load";
    this.failCreate = false;
    this.width = 960;
    this.height = 632;
  },
  /** Последната направена и още жива карта. */
  get map(): FakeMap {
    const alive = this.maps.filter((map) => !map.removed);
    const last = alive[alive.length - 1];
    if (!last) throw new Error("no map");
    return last;
  },
};

const SIZE = 512;
const latitudeOf = (y: number, zoom: number) =>
  (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / (SIZE * 2 ** zoom)))) * 180) / Math.PI;
const longitudeOf = (x: number, zoom: number) => (x / (SIZE * 2 ** zoom)) * 360 - 180;

class FakeMap {
  options: Record<string, unknown>;
  removed = false;
  center: LngLat = [0, 0];
  zoom = 0;
  /** Последното движение, както е поискано. */
  lastMove: CameraOptions | null = null;
  styleUrl: string | null = null;
  transformStyle: ((previous: unknown, next: unknown) => unknown) | null = null;
  controls: Array<{ control: unknown; position: string }> = [];
  rotationOff: string[] = [];
  private listeners = new Map<string, Set<Listener>>();
  private canvasContainer = document.createElement("div");

  keyboard = { disableRotation: () => void this.rotationOff.push("keyboard") };
  touchZoomRotate = { disableRotation: () => void this.rotationOff.push("touch") };

  constructor(options: Record<string, unknown>) {
    if (fake.failCreate) throw new Error("Failed to initialize WebGL");
    this.options = options;
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-label", (options.locale as Record<string, string>)["Map.Title"] ?? "Map");
    canvas.setAttribute("role", "region");
    canvas.tabIndex = 0;
    this.canvasContainer.appendChild(canvas);
    (options.container as HTMLElement).appendChild(this.canvasContainer);
    this.apply(this.cameraForBounds(options.bounds as Box, options.fitBoundsOptions as { padding: number }));
    fake.maps.push(this);
  }

  on(type: string, listener: Listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
    return this;
  }

  off(type: string, listener: Listener) {
    this.listeners.get(type)?.delete(listener);
    return this;
  }

  fire(type: string, event: Record<string, unknown> = {}) {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener({ type, ...event });
  }

  setStyle(url: string, options?: { transformStyle?: (previous: unknown, next: unknown) => unknown }) {
    this.styleUrl = url;
    this.transformStyle = options?.transformStyle ?? null;
    const answer = fake.style;
    queueMicrotask(() => {
      if (this.removed || answer === "silent") return;
      this.fire(answer === "load" ? "style.load" : "error", { error: new Error("style") });
    });
    return this;
  }

  addControl(control: unknown, position: string) {
    this.controls.push({ control, position });
    return this;
  }

  remove() {
    this.removed = true;
    this.canvasContainer.remove();
  }

  getCanvasContainer() {
    return this.canvasContainer;
  }

  /** Сменените свойства на слоевете: „слой.свойство“ → стойност. */
  paint: Record<string, unknown> = {};

  /** Колкото от стила на доставчика трябва: един слой с имена на селища и един с улици. */
  getStyle() {
    return {
      layers: [
        { id: "label_city", type: "symbol", "source-layer": "place" },
        { id: "highway-name-major", type: "symbol", "source-layer": "transportation_name" },
      ],
    };
  }

  setPaintProperty(layer: string, name: string, value: unknown) {
    this.paint[`${layer}.${name}`] = value;
    return this;
  }

  getContainer() {
    return { clientWidth: fake.width, clientHeight: fake.height };
  }

  getZoom() {
    return this.zoom;
  }

  getCenter() {
    return { lng: this.center[0], lat: this.center[1] };
  }

  getBounds() {
    const middle = worldPoint({ longitude: this.center[0], latitude: this.center[1] }, this.zoom);
    const west = longitudeOf(middle.x - fake.width / 2, this.zoom);
    const east = longitudeOf(middle.x + fake.width / 2, this.zoom);
    const north = latitudeOf(middle.y - fake.height / 2, this.zoom);
    const south = latitudeOf(middle.y + fake.height / 2, this.zoom);
    return { getWest: () => west, getSouth: () => south, getEast: () => east, getNorth: () => north };
  }

  project([longitude, latitude]: LngLat) {
    const point = worldPoint({ longitude, latitude }, this.zoom);
    const middle = worldPoint({ longitude: this.center[0], latitude: this.center[1] }, this.zoom);
    return { x: point.x - middle.x + fake.width / 2, y: point.y - middle.y + fake.height / 2 };
  }

  cameraForBounds([[west, south], [east, north]]: Box, options?: { padding?: number | Padding; maxZoom?: number }) {
    const given = options?.padding ?? 0;
    const pad = typeof given === "number" ? { top: given, bottom: given, left: given, right: given } : given;
    const from = worldPoint({ longitude: west, latitude: north }, 0);
    const to = worldPoint({ longitude: east, latitude: south }, 0);
    const scale = Math.min(
      (fake.width - pad.left - pad.right) / (to.x - from.x),
      (fake.height - pad.top - pad.bottom) / (to.y - from.y),
    );
    const zoom = Math.min(Math.log2(scale), options?.maxZoom ?? 18);
    return { center: [(west + east) / 2, latitudeOf((from.y + to.y) / 2, 0)] as LngLat, zoom };
  }

  private apply(camera: CameraOptions) {
    if (camera.center) this.center = camera.center;
    if (camera.zoom !== undefined) this.zoom = camera.zoom;
  }

  private move(camera: CameraOptions, event: Record<string, unknown> = {}) {
    this.lastMove = camera;
    this.apply(camera);
    this.fire("move", event);
    this.fire("moveend", event);
    return this;
  }

  jumpTo(camera: CameraOptions, event?: Record<string, unknown>) {
    return this.move(camera, event);
  }

  easeTo(camera: CameraOptions, event?: Record<string, unknown>) {
    return this.move(camera, event);
  }

  flyTo(camera: CameraOptions, event?: Record<string, unknown>) {
    return this.move(camera, event);
  }

  /** Както в библиотеката: fitBounds лети през flyTo. */
  fitBounds(box: Box, options?: { padding?: number; animate?: boolean }, event?: Record<string, unknown>) {
    return this.flyTo({ ...this.cameraForBounds(box, options), animate: options?.animate }, event);
  }

  /** Колко пъти е спряно движение по средата. */
  stops = 0;

  stop() {
    this.stops += 1;
    return this;
  }

  /** Човек дърпа (или приближава) картата сам. */
  drag(center: LngLat, zoom: number = this.zoom) {
    const event = { originalEvent: new MouseEvent("mouseup") };
    this.apply({ center, zoom });
    this.fire("move", event);
    this.fire("dragend", event);
    this.fire("moveend", event);
  }

  /** Човек приближава или отдалечава с бутоните, клавиатурата или колелцето: без влачене. */
  zoomByPerson(zoom: number) {
    this.fire("zoomstart", { originalEvent: new MouseEvent("click") });
    this.move({ zoom }, { originalEvent: new MouseEvent("click") });
  }

  /** Посочено място върху самата карта (значка или празно). `clicks` е поредното щракване. */
  click(target: Element = this.canvasContainer, at: LngLat = this.center, clicks = 1) {
    this.fire("click", { originalEvent: { target, detail: clicks }, lngLat: { lng: at[0], lat: at[1] } });
  }

  /** Двойно щракване с мишката, както идва от библиотеката: две щраквания, после приближаване. */
  doubleClick(at: LngLat, target: Element = this.canvasContainer) {
    this.click(target, at, 1);
    this.click(target, at, 2);
    const originalEvent = new MouseEvent("dblclick");
    this.fire("dblclick", { originalEvent, lngLat: { lng: at[0], lat: at[1] } });
    this.fire("zoomstart", { originalEvent });
    this.move({ zoom: this.zoom + 1 }, { originalEvent });
  }

  /** Двойно докосване: щракване идва само от първото, после картата се приближава. */
  doubleTap(at: LngLat) {
    this.click(this.canvasContainer, at, 1);
    const originalEvent = { type: "touchend" };
    this.fire("zoomstart", { originalEvent });
    this.move({ zoom: this.zoom + 1 }, { originalEvent });
  }

  /** Значката, в която е този елемент. */
  markerOf(element: Element): FakeMarker {
    const marker = [...this.markers].find((item) => item.element.contains(element));
    if (!marker) throw new Error("no marker");
    return marker;
  }

  markers = new Set<FakeMarker>();
}

class FakeMarker {
  element: HTMLElement;
  anchor: string;
  lngLat: LngLat | null = null;
  offset: [number, number] = [0, 0];
  draggable: boolean;
  private map: FakeMap | null = null;
  private listeners = new Map<string, Listener>();

  constructor({ element, anchor, draggable }: { element: HTMLElement; anchor?: string; draggable?: boolean }) {
    this.element = element;
    this.anchor = anchor ?? "center";
    this.draggable = draggable ?? false;
  }

  on(type: string, listener: Listener) {
    this.listeners.set(type, listener);
    return this;
  }

  getLngLat() {
    return { lng: this.lngLat![0], lat: this.lngLat![1] };
  }

  /** Човек е провлачил значката и я е пуснал на това място. */
  dragTo(lngLat: LngLat) {
    if (!this.draggable) throw new Error("marker is not draggable");
    this.lngLat = lngLat;
    this.listeners.get("dragend")?.({ type: "dragend" });
  }

  setLngLat(lngLat: LngLat) {
    this.lngLat = lngLat;
    return this;
  }

  setOffset(offset: [number, number]) {
    this.offset = offset;
    return this;
  }

  addTo(map: FakeMap) {
    this.map = map;
    map.markers.add(this);
    map.getCanvasContainer().appendChild(this.element);
    return this;
  }

  remove() {
    this.map?.markers.delete(this);
    this.element.remove();
    return this;
  }
}

class Control {
  constructor(public options?: Record<string, unknown>) {}
}
class FakeAttributionControl extends Control {}
class FakeNavigationControl extends Control {}

export {
  FakeAttributionControl as AttributionControl,
  FakeMap as Map,
  FakeMarker as Marker,
  FakeNavigationControl as NavigationControl,
};
export type { FakeMap, FakeMarker };
