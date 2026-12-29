import type { DeleteAction, PortId, StageIndex, StationId } from "./erd-stations-rules";

export interface ColumnDef {
  name: string;
  tag: "PK" | "FK" | "";
  portId?: PortId;
}

export interface StationBox {
  id: StationId;
  title: string;
  subtitle?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  columns: ColumnDef[];
  headerHeight: number;
  rowHeight: number;
}

export interface PortDef {
  id: PortId;
  station: StationId;
  x: number;
  y: number;
  side: "left" | "right" | "top" | "bottom";
  /** True when the port is an interactive connection endpoint for this stage. */
  interactive: boolean;
}

export interface DropZoneBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LeverStopDef {
  action: DeleteAction;
  x: number;
}

export interface LeverGeom {
  x: number;
  y: number;
  w: number;
  h: number;
  stops: readonly LeverStopDef[];
}

export interface StageLayout {
  width: number;
  height: number;
  stations: StationBox[];
  ports: PortDef[];
  dropZone: DropZoneBox | null;
  junctionDock: StationBox | null;
  lever: LeverGeom | null;
}

export const WIDE_SIZE = { width: 880, height: 390 } as const;
export const COMPACT_SIZE = { width: 360, height: 440 } as const;

const HEADER_H = 34;
const ROW_H = 30;
const COMPACT_HEADER_H = 30;
const COMPACT_ROW_H = 26;

function makeStation(
  id: StationId,
  title: string,
  x: number,
  y: number,
  w: number,
  columns: ColumnDef[],
  compact: boolean,
  subtitle?: string,
): StationBox {
  const headerHeight = compact ? COMPACT_HEADER_H : HEADER_H;
  const rowHeight = compact ? COMPACT_ROW_H : ROW_H;
  const h = headerHeight + columns.length * rowHeight + 8;
  return { id, title, subtitle, x, y, w, h, columns, headerHeight, rowHeight };
}

function portPos(station: StationBox, colIndex: number, side: "left" | "right" | "top" | "bottom") {
  const rowCenterY = station.y + station.headerHeight + colIndex * station.rowHeight + station.rowHeight / 2 + 2;
  if (side === "left") return { x: station.x, y: rowCenterY };
  if (side === "right") return { x: station.x + station.w, y: rowCenterY };
  if (side === "top") return { x: station.x + station.w / 2, y: station.y };
  return { x: station.x + station.w / 2, y: station.y + station.h };
}

function buildPortsForStations(
  stations: StationBox[],
  sideMap: Partial<Record<PortId, "left" | "right" | "top" | "bottom">>,
  interactiveSet: ReadonlySet<PortId>,
): PortDef[] {
  const ports: PortDef[] = [];
  for (const station of stations) {
    station.columns.forEach((col, index) => {
      if (!col.portId) return;
      const side = sideMap[col.portId] ?? "right";
      const pos = portPos(station, index, side);
      ports.push({
        id: col.portId,
        station: station.id,
        x: pos.x,
        y: pos.y,
        side,
        interactive: interactiveSet.has(col.portId),
      });
    });
  }
  return ports;
}

export function getStageLayout(stage: StageIndex, compact: boolean): StageLayout {
  const width = compact ? COMPACT_SIZE.width : WIDE_SIZE.width;
  const height = compact ? COMPACT_SIZE.height : WIDE_SIZE.height;

  if (stage === 0) {
    const usersCols: ColumnDef[] = [
      { name: "id", tag: "PK", portId: "users.id" },
      { name: "name", tag: "" },
    ];
    const ordersCols: ColumnDef[] = [
      { name: "id", tag: "PK", portId: "orders.id" },
      { name: "user_id", tag: "FK", portId: "orders.user_id" },
      { name: "total", tag: "" },
    ];
    const productsCols: ColumnDef[] = [
      { name: "id", tag: "PK", portId: "products.id" },
      { name: "name", tag: "" },
      { name: "price", tag: "" },
    ];

    const stations = compact
      ? [
          makeStation("users", "users", 18, 28, 150, usersCols, true),
          makeStation("orders", "orders", 192, 168, 150, ordersCols, true),
          makeStation("products", "products", 18, 294, 150, productsCols, true),
        ]
      : [
          makeStation("users", "users", 44, 62, 198, usersCols, false),
          makeStation("orders", "orders", 341, 146, 206, ordersCols, false),
          makeStation("products", "products", 638, 62, 198, productsCols, false),
        ];

    const sideMap: Partial<Record<PortId, "left" | "right">> = compact
      ? {
          "users.id": "right",
          "orders.id": "left",
          "orders.user_id": "left",
          "products.id": "right",
        }
      : {
          "users.id": "right",
          "orders.id": "left",
          "orders.user_id": "left",
          "products.id": "left",
        };
    const interactive = new Set<PortId>(["users.id", "orders.id", "orders.user_id", "products.id"]);

    return {
      width,
      height,
      stations,
      ports: buildPortsForStations(stations, sideMap, interactive),
      dropZone: null,
      junctionDock: null,
      lever: null,
    };
  }

  if (stage === 1) {
    const ordersCols: ColumnDef[] = [
      { name: "id", tag: "PK", portId: "orders.id" },
      { name: "user_id", tag: "FK" },
      { name: "total", tag: "" },
    ];
    const productsCols: ColumnDef[] = [
      { name: "id", tag: "PK", portId: "products.id" },
      { name: "name", tag: "" },
      { name: "price", tag: "" },
    ];
    const junctionCols: ColumnDef[] = [
      { name: "order_id", tag: "FK", portId: "order_items.order_id" },
      { name: "product_id", tag: "FK", portId: "order_items.product_id" },
      { name: "qty", tag: "" },
    ];

    const orders = compact
      ? makeStation("orders", "orders", 18, 22, 146, ordersCols, true)
      : makeStation("orders", "orders", 44, 58, 196, ordersCols, false);
    const products = compact
      ? makeStation("products", "products", 196, 22, 146, productsCols, true)
      : makeStation("products", "products", 640, 58, 196, productsCols, false);
    const dropZone: DropZoneBox = compact
      ? { x: 86, y: 162, w: 188, h: 120 }
      : { x: 330, y: 54, w: 220, h: 142 };
    const placedJunction = compact
      ? makeStation("order_items", "order_items", 94, 168, 172, junctionCols, true)
      : makeStation("order_items", "order_items", 340, 58, 200, junctionCols, false);
    const dockJunction = compact
      ? makeStation("order_items", "order_items", 94, 308, 172, junctionCols, true)
      : makeStation("order_items", "order_items", 340, 232, 200, junctionCols, false);

    const stations = [orders, products, placedJunction];
    const sideMap: Partial<Record<PortId, "left" | "right" | "top">> = compact
      ? {
          "orders.id": "right",
          "products.id": "left",
          "order_items.order_id": "left",
          "order_items.product_id": "right",
        }
      : {
          "orders.id": "right",
          "products.id": "left",
          "order_items.order_id": "left",
          "order_items.product_id": "right",
        };
    const interactive = new Set<PortId>(["orders.id", "products.id"]);

    return {
      width,
      height,
      stations,
      ports: buildPortsForStations(stations, sideMap, interactive),
      dropZone,
      junctionDock: dockJunction,
      lever: null,
    };
  }

  if (stage === 2) {
    const usersCols: ColumnDef[] = [
      { name: "id = 3", tag: "PK", portId: "users.id" },
      { name: "name: Lan", tag: "" },
    ];
    const ordersCols: ColumnDef[] = [
      { name: "#7 (user_id=3)", tag: "FK", portId: "orders.user_id" },
      { name: "#8 (user_id=3)", tag: "FK" },
    ];

    const stations = compact
      ? [
          makeStation("users", "users", 20, 24, 150, usersCols, true),
          makeStation("orders", "orders", 190, 24, 150, ordersCols, true),
        ]
      : [
          makeStation("users", "users", 68, 56, 224, usersCols, false),
          makeStation("orders", "orders", 588, 56, 224, ordersCols, false),
        ];

    const lever: LeverGeom = compact
      ? {
          x: 34,
          y: 266,
          w: 292,
          h: 64,
          stops: [
            { action: "restrict", x: 78 },
            { action: "cascade", x: 180 },
            { action: "set-null", x: 282 },
          ],
        }
      : {
          x: 240,
          y: 256,
          w: 400,
          h: 68,
          stops: [
            { action: "restrict", x: 300 },
            { action: "cascade", x: 440 },
            { action: "set-null", x: 580 },
          ],
        };

    const sideMap: Partial<Record<PortId, "left" | "right">> = {
      "users.id": "right",
      "orders.user_id": "left",
    };

    return {
      width,
      height,
      stations,
      ports: buildPortsForStations(stations, sideMap, new Set()),
      dropZone: null,
      junctionDock: null,
      lever,
    };
  }

  // Stage 3: library-recall (no hints)
  const readersCols: ColumnDef[] = [
    { name: "id", tag: "PK", portId: "readers.id" },
    { name: "name", tag: "" },
  ];
  const loansCols: ColumnDef[] = [
    { name: "id", tag: "PK", portId: "loans.id" },
    { name: "reader_id", tag: "FK", portId: "loans.reader_id" },
    { name: "book_id", tag: "FK", portId: "loans.book_id" },
    { name: "due_at", tag: "" },
  ];
  const booksCols: ColumnDef[] = [
    { name: "id", tag: "PK", portId: "books.id" },
    { name: "title", tag: "" },
  ];

  const stations = compact
    ? [
        makeStation("readers", "readers", 18, 22, 148, readersCols, true),
        makeStation("books", "books", 194, 22, 148, booksCols, true),
        makeStation("loans", "loans", 92, 226, 176, loansCols, true),
      ]
    : [
        makeStation("readers", "readers", 44, 62, 198, readersCols, false),
        makeStation("loans", "loans", 336, 118, 208, loansCols, false),
        makeStation("books", "books", 638, 62, 198, booksCols, false),
      ];

  const sideMap: Partial<Record<PortId, "left" | "right">> = compact
    ? {
        "readers.id": "right",
        "books.id": "left",
        "loans.id": "left",
        "loans.reader_id": "left",
        "loans.book_id": "right",
      }
    : {
        "readers.id": "right",
        "loans.id": "left",
        "loans.reader_id": "left",
        "loans.book_id": "right",
        "books.id": "left",
      };
  const interactive = new Set<PortId>(["readers.id", "loans.id", "loans.reader_id", "loans.book_id", "books.id"]);

  return {
    width,
    height,
    stations,
    ports: buildPortsForStations(stations, sideMap, interactive),
    dropZone: null,
    junctionDock: null,
    lever: null,
  };
}

export function findNearestPort(
  ports: readonly PortDef[],
  x: number,
  y: number,
  maxDist: number,
  exclude?: PortId,
): PortDef | null {
  let best: PortDef | null = null;
  let bestDist = maxDist;
  for (const port of ports) {
    if (!port.interactive || port.id === exclude) continue;
    const dist = Math.hypot(port.x - x, port.y - y);
    if (dist <= bestDist) {
      bestDist = dist;
      best = port;
    }
  }
  return best;
}

export function isPointInDropZone(zone: DropZoneBox, x: number, y: number, pad = 18): boolean {
  return x >= zone.x - pad && x <= zone.x + zone.w + pad && y >= zone.y - pad && y <= zone.y + zone.h + pad;
}

export function leverActionAtX(lever: LeverGeom, x: number): DeleteAction {
  let closest = lever.stops[0]!;
  let minDiff = Math.abs(x - closest.x);
  for (const stop of lever.stops.slice(1)) {
    const diff = Math.abs(x - stop.x);
    if (diff < minDiff) {
      minDiff = diff;
      closest = stop;
    }
  }
  return closest.action;
}

/** Smooth cubic Bezier track path between two coordinates. */
export function railPath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.abs(x2 - x1);
  const handle = Math.max(46, Math.min(130, dx * 0.5));
  const c1x = x1 + (x2 >= x1 ? handle : -handle);
  const c2x = x2 + (x2 >= x1 ? -handle : handle);
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${c1x.toFixed(1)} ${y1.toFixed(1)}, ${c2x.toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}
