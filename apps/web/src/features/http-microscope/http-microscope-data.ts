import type { HttpMicroscopeTextKey } from "./http-microscope-texts";

export const PLAY_KEY = "http-microscope";
export const MAX_PLAY_MISSES = 99;
export const MAX_PLAY_KEY_LENGTH = 40;
export const MAX_PLAY_RESULTS = 40;

export const STATION_IDS = ["browser", "bff", "api", "db"] as const;
export type StationId = (typeof STATION_IDS)[number];

export const SCENARIO_IDS = ["valid-201", "invalid-400", "expired-401", "conflict-409"] as const;
export type ScenarioId = (typeof SCENARIO_IDS)[number];

export type ToneKind = "good" | "amber" | "bad" | "accent";

export interface StationMeta {
  id: StationId;
  order: number;
  labelText: HttpMicroscopeTextKey;
  roleText: HttpMicroscopeTextKey;
  shortCode: string;
  /** Position ratio (0..1) along the curved railway diorama track. */
  trackT: number;
}

export interface StationHop {
  reached: boolean;
  stoppedHere: boolean;
  method: string;
  path: string;
  requestHeaders: string;
  requestBody: string;
  responseHeaders: string;
  responseBody: string;
  noteText: HttpMicroscopeTextKey;
}

export interface HttpScenario {
  id: ScenarioId;
  status: 201 | 400 | 401 | 409;
  statusText: string;
  tone: ToneKind;
  stopStation: StationId;
  labelText: HttpMicroscopeTextKey;
  hintText: HttpMicroscopeTextKey;
  summaryText: HttpMicroscopeTextKey;
  hops: Record<StationId, StationHop>;
}

export interface PlayResultEntry {
  key: ScenarioId;
  misses: number;
}

export interface PlayPayload {
  playKey: typeof PLAY_KEY;
  results: PlayResultEntry[];
}

export const STATIONS: readonly StationMeta[] = [
  { id: "browser", order: 0, labelText: "stationBrowser", roleText: "stationBrowserRole", shortCode: "UI", trackT: 0.08 },
  { id: "bff", order: 1, labelText: "stationBff", roleText: "stationBffRole", shortCode: "BFF", trackT: 0.36 },
  { id: "api", order: 2, labelText: "stationApi", roleText: "stationApiRole", shortCode: ".NET", trackT: 0.64 },
  { id: "db", order: 3, labelText: "stationDb", roleText: "stationDbRole", shortCode: "PG", trackT: 0.92 },
];

export function stationIndex(id: StationId): number {
  return STATION_IDS.indexOf(id);
}

export function getStation(id: StationId): StationMeta {
  return STATIONS.find((station) => station.id === id) ?? STATIONS[0]!;
}

const SKIPPED_HEADERS = "(no hop)";

function skippedHop(noteText: HttpMicroscopeTextKey, path: string): StationHop {
  return {
    reached: false,
    stoppedHere: false,
    method: "POST",
    path,
    requestHeaders: SKIPPED_HEADERS,
    requestBody: "{}",
    responseHeaders: SKIPPED_HEADERS,
    responseBody: "{}",
    noteText,
  };
}

export const SCENARIOS: readonly HttpScenario[] = [
  {
    id: "valid-201",
    status: 201,
    statusText: "201 Created",
    tone: "good",
    stopStation: "db",
    labelText: "scenario201Label",
    hintText: "scenario201Hint",
    summaryText: "scenario201Summary",
    hops: {
      browser: {
        reached: true,
        stoppedHere: false,
        method: "POST",
        path: "/bff/api/items",
        requestHeaders: "Content-Type: application/json\nCookie: __Host-sid=<httpOnly>",
        requestBody: JSON.stringify({ title: "Learn HTTP flow", status: "todo", expectedVersion: 1 }, null, 2),
        responseHeaders: "HTTP/1.1 201 Created\nContent-Type: application/json",
        responseBody: JSON.stringify({ id: "itm_8f3a", title: "Learn HTTP flow", status: "todo", version: 1 }, null, 2),
        noteText: "note201Browser",
      },
      bff: {
        reached: true,
        stoppedHere: false,
        method: "POST",
        path: "/api/items",
        requestHeaders: "Content-Type: application/json\nAuthorization: Bearer <server-token>\nX-Internal-Key: <redacted>",
        requestBody: JSON.stringify({ title: "Learn HTTP flow", status: "todo", expectedVersion: 1 }, null, 2),
        responseHeaders: "HTTP/1.1 201 Created\nCache-Control: no-store",
        responseBody: JSON.stringify({ id: "itm_8f3a", title: "Learn HTTP flow", status: "todo", version: 1 }, null, 2),
        noteText: "note201Bff",
      },
      api: {
        reached: true,
        stoppedHere: false,
        method: "POST",
        path: "/api/items · handler",
        requestHeaders: "User-Id: 0f4c3a8e\nValidation: passed",
        requestBody: JSON.stringify({ title: "Learn HTTP flow", status: "todo", expectedVersion: 1 }, null, 2),
        responseHeaders: "HTTP/1.1 201 Created\nLocation: /api/items/itm_8f3a",
        responseBody: JSON.stringify({ id: "itm_8f3a", title: "Learn HTTP flow", status: "todo", version: 1 }, null, 2),
        noteText: "note201Api",
      },
      db: {
        reached: true,
        stoppedHere: true,
        method: "SQL",
        path: "INSERT INTO items",
        requestHeaders: "Transaction: READ COMMITTED\nConstraint: version = 1",
        requestBody: "INSERT INTO items (id, title, status, version)\nVALUES ('itm_8f3a', 'Learn HTTP flow', 'todo', 1);",
        responseHeaders: "Command: INSERT 0 1\nDuration: 4ms",
        responseBody: JSON.stringify({ id: "itm_8f3a", version: 1, committed: true }, null, 2),
        noteText: "note201Db",
      },
    },
  },
  {
    id: "invalid-400",
    status: 400,
    statusText: "400 Bad Request",
    tone: "amber",
    stopStation: "api",
    labelText: "scenario400Label",
    hintText: "scenario400Hint",
    summaryText: "scenario400Summary",
    hops: {
      browser: {
        reached: true,
        stoppedHere: false,
        method: "POST",
        path: "/bff/api/items",
        requestHeaders: "Content-Type: application/json\nCookie: __Host-sid=<httpOnly>",
        requestBody: JSON.stringify({ title: "   ", status: "todo", expectedVersion: 1 }, null, 2),
        responseHeaders: "HTTP/1.1 400 Bad Request\nContent-Type: application/problem+json",
        responseBody: JSON.stringify({ status: 400, code: "validation_error", errors: { title: ["required"] } }, null, 2),
        noteText: "note400Browser",
      },
      bff: {
        reached: true,
        stoppedHere: false,
        method: "POST",
        path: "/api/items",
        requestHeaders: "Content-Type: application/json\nAuthorization: Bearer <server-token>\nX-Internal-Key: <redacted>",
        requestBody: JSON.stringify({ title: "   ", status: "todo", expectedVersion: 1 }, null, 2),
        responseHeaders: "HTTP/1.1 400 Bad Request\nContent-Type: application/problem+json",
        responseBody: JSON.stringify({ status: 400, code: "validation_error", errors: { title: ["required"] } }, null, 2),
        noteText: "note400Bff",
      },
      api: {
        reached: true,
        stoppedHere: true,
        method: "POST",
        path: "/api/items · validator",
        requestHeaders: "User-Id: 0f4c3a8e\nRule: title.Trim().Length > 0",
        requestBody: JSON.stringify({ title: "   ", status: "todo", expectedVersion: 1 }, null, 2),
        responseHeaders: "HTTP/1.1 400 Bad Request\nContent-Type: application/problem+json",
        responseBody: JSON.stringify({ status: 400, code: "validation_error", errors: { title: ["required"] } }, null, 2),
        noteText: "note400Api",
      },
      db: skippedHop("note400Db", "INSERT INTO items"),
    },
  },
  {
    id: "expired-401",
    status: 401,
    statusText: "401 Unauthorized",
    tone: "bad",
    stopStation: "bff",
    labelText: "scenario401Label",
    hintText: "scenario401Hint",
    summaryText: "scenario401Summary",
    hops: {
      browser: {
        reached: true,
        stoppedHere: false,
        method: "POST",
        path: "/bff/api/items",
        requestHeaders: "Content-Type: application/json\nCookie: __Host-sid=<expired>",
        requestBody: JSON.stringify({ title: "Learn HTTP flow", status: "todo", expectedVersion: 1 }, null, 2),
        responseHeaders: "HTTP/1.1 401 Unauthorized\nSet-Cookie: __Host-sid=; Max-Age=0",
        responseBody: JSON.stringify({ status: 401, code: "session_expired" }, null, 2),
        noteText: "note401Browser",
      },
      bff: {
        reached: true,
        stoppedHere: true,
        method: "POST",
        path: "/bff/api/items · auth gate",
        requestHeaders: "Cookie: __Host-sid=<expired>\nSession lookup: miss",
        requestBody: JSON.stringify({ title: "Learn HTTP flow", status: "todo", expectedVersion: 1 }, null, 2),
        responseHeaders: "HTTP/1.1 401 Unauthorized\nWWW-Authenticate: Session",
        responseBody: JSON.stringify({ status: 401, code: "session_expired" }, null, 2),
        noteText: "note401Bff",
      },
      api: skippedHop("note401Api", "/api/items"),
      db: skippedHop("note401Db", "INSERT INTO items"),
    },
  },
  {
    id: "conflict-409",
    status: 409,
    statusText: "409 Conflict",
    tone: "accent",
    stopStation: "db",
    labelText: "scenario409Label",
    hintText: "scenario409Hint",
    summaryText: "scenario409Summary",
    hops: {
      browser: {
        reached: true,
        stoppedHere: false,
        method: "POST",
        path: "/bff/api/items",
        requestHeaders: "Content-Type: application/json\nCookie: __Host-sid=<httpOnly>",
        requestBody: JSON.stringify({ id: "itm_8f3a", title: "Learn HTTP flow", expectedVersion: 2 }, null, 2),
        responseHeaders: "HTTP/1.1 409 Conflict\nContent-Type: application/problem+json",
        responseBody: JSON.stringify({ status: 409, code: "version_conflict", currentVersion: 3 }, null, 2),
        noteText: "note409Browser",
      },
      bff: {
        reached: true,
        stoppedHere: false,
        method: "POST",
        path: "/api/items",
        requestHeaders: "Content-Type: application/json\nAuthorization: Bearer <server-token>\nX-Internal-Key: <redacted>",
        requestBody: JSON.stringify({ id: "itm_8f3a", title: "Learn HTTP flow", expectedVersion: 2 }, null, 2),
        responseHeaders: "HTTP/1.1 409 Conflict\nContent-Type: application/problem+json",
        responseBody: JSON.stringify({ status: 409, code: "version_conflict", currentVersion: 3 }, null, 2),
        noteText: "note409Bff",
      },
      api: {
        reached: true,
        stoppedHere: false,
        method: "POST",
        path: "/api/items · handler",
        requestHeaders: "User-Id: 0f4c3a8e\nValidation: passed",
        requestBody: JSON.stringify({ id: "itm_8f3a", title: "Learn HTTP flow", expectedVersion: 2 }, null, 2),
        responseHeaders: "HTTP/1.1 409 Conflict\nContent-Type: application/problem+json",
        responseBody: JSON.stringify({ status: 409, code: "version_conflict", currentVersion: 3 }, null, 2),
        noteText: "note409Api",
      },
      db: {
        reached: true,
        stoppedHere: true,
        method: "SQL",
        path: "items · version guard",
        requestHeaders: "Transaction: SERIALIZABLE\nExpected version: 2",
        requestBody: "UPDATE items SET title = 'Learn HTTP flow', version = 3\nWHERE id = 'itm_8f3a' AND version = 2;",
        responseHeaders: "Command: UPDATE 0\nCurrent row version: 3",
        responseBody: JSON.stringify({ conflict: true, expectedVersion: 2, currentVersion: 3 }, null, 2),
        noteText: "note409Db",
      },
    },
  },
];

export function getScenario(id: ScenarioId): HttpScenario {
  return SCENARIOS.find((scenario) => scenario.id === id) ?? SCENARIOS[0]!;
}

export function clampMisses(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(MAX_PLAY_MISSES, Math.max(0, Math.trunc(value)));
}

/** PlayPolicy.cs-compliant payload: lowercase kebab keys, 0..99 clamped misses. */
export function buildPlayPayload(missesByScenario: Partial<Record<ScenarioId, number>>): PlayPayload {
  return {
    playKey: PLAY_KEY,
    results: SCENARIO_IDS.map((key) => ({
      key,
      misses: clampMisses(missesByScenario[key] ?? 0),
    })),
  };
}

export function isCorrectPrediction(scenario: HttpScenario, guess: StationId): boolean {
  return scenario.stopStation === guess;
}
