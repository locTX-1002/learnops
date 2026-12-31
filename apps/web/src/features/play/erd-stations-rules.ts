import type { PlayResult } from "./tones";

export const ERD_QUESTION_KEYS = [
  "fk-many-side",
  "many-to-many-junction",
  "on-delete-policy",
  "library-recall",
] as const;

export type ErdQuestionKey = (typeof ERD_QUESTION_KEYS)[number];
export type StageIndex = 0 | 1 | 2 | 3;
export type DeleteAction = "restrict" | "cascade" | "set-null";

export type PortId =
  | "users.id"
  | "users.name"
  | "orders.id"
  | "orders.user_id"
  | "orders.total"
  | "products.id"
  | "products.name"
  | "products.price"
  | "order_items.order_id"
  | "order_items.product_id"
  | "order_items.qty"
  | "readers.id"
  | "readers.name"
  | "loans.id"
  | "loans.reader_id"
  | "loans.book_id"
  | "loans.due_at"
  | "books.id"
  | "books.title";

export type StationId = "users" | "orders" | "products" | "order_items" | "readers" | "loans" | "books";

export interface RailConnection {
  from: PortId;
  to: PortId;
}

export type ErdOutcomeCode =
  | "fk-ok"
  | "fk-reverse"
  | "fk-wrong-table"
  | "fk-wrong-column"
  | "junction-jam"
  | "junction-ok"
  | "delete-restrict-ok"
  | "delete-cascade-warn"
  | "delete-set-null-warn"
  | "recall-reader-ok"
  | "recall-book-ok"
  | "recall-all-ok"
  | "recall-reverse"
  | "recall-direct-jam"
  | "recall-wrong-target"
  | "recall-already-connected"
  | "same-station";

export interface ErdFeedback {
  code: ErdOutcomeCode;
  tone: "good" | "bad" | "info";
}

export interface ErdGameState {
  stage: StageIndex;
  connections: RailConnection[];
  junctionPlaced: boolean;
  deleteChoice: DeleteAction | null;
  derailed: boolean;
  jammed: boolean;
  reverseFlashPort: PortId | null;
  stageSolved: boolean;
  misses: Record<ErdQuestionKey, number>;
  feedback: ErdFeedback | null;
  finished: boolean;
}

const MAX_MISSES = 99;

export function createInitialErdState(): ErdGameState {
  return {
    stage: 0,
    connections: [],
    junctionPlaced: false,
    deleteChoice: null,
    derailed: false,
    jammed: false,
    reverseFlashPort: null,
    stageSolved: false,
    misses: {
      "fk-many-side": 0,
      "many-to-many-junction": 0,
      "on-delete-policy": 0,
      "library-recall": 0,
    },
    feedback: null,
    finished: false,
  };
}

export function currentQuestionKey(stage: StageIndex): ErdQuestionKey {
  return ERD_QUESTION_KEYS[stage];
}

export function stationOf(port: PortId): StationId {
  return port.split(".")[0] as StationId;
}

export function availablePortsForStage(stage: StageIndex): readonly PortId[] {
  if (stage === 0) return ["users.id", "orders.id", "orders.user_id", "products.id"];
  if (stage === 1) return ["orders.id", "products.id"];
  if (stage === 2) return [];
  return ["readers.id", "loans.id", "loans.reader_id", "loans.book_id", "books.id"];
}

function addMiss(misses: Record<ErdQuestionKey, number>, key: ErdQuestionKey): Record<ErdQuestionKey, number> {
  return {
    ...misses,
    [key]: Math.min(MAX_MISSES, misses[key] + 1),
  };
}

function hasConnection(connections: readonly RailConnection[], from: PortId, to: PortId): boolean {
  return connections.some((c) => c.from === from && c.to === to);
}

/** Handles connecting two ports by drag or keyboard picker. Same-station drops do not count as misses. */
export function connectPorts(state: ErdGameState, from: PortId, to: PortId): ErdGameState {
  if (state.finished || state.stageSolved || from === to) return state;

  if (stationOf(from) === stationOf(to)) {
    return {
      ...state,
      feedback: { code: "same-station", tone: "info" },
    };
  }

  const fromStation = stationOf(from);
  const toStation = stationOf(to);

  if (state.stage === 0) {
    if (from === "orders.user_id" && to === "users.id") {
      return {
        ...state,
        connections: [{ from, to }],
        derailed: false,
        jammed: false,
        reverseFlashPort: null,
        stageSolved: true,
        feedback: { code: "fk-ok", tone: "good" },
      };
    }

    if (fromStation === "users" && toStation === "orders") {
      return {
        ...state,
        derailed: true,
        jammed: false,
        reverseFlashPort: "users.id",
        misses: addMiss(state.misses, "fk-many-side"),
        feedback: { code: "fk-reverse", tone: "bad" },
      };
    }

    const involvesProducts = fromStation === "products" || toStation === "products";
    return {
      ...state,
      derailed: false,
      jammed: false,
      reverseFlashPort: null,
      misses: addMiss(state.misses, "fk-many-side"),
      feedback: { code: involvesProducts ? "fk-wrong-table" : "fk-wrong-column", tone: "bad" },
    };
  }

  if (state.stage === 1) {
    const directOrdersProducts =
      (fromStation === "orders" && toStation === "products") ||
      (fromStation === "products" && toStation === "orders");
    if (directOrdersProducts) {
      return {
        ...state,
        jammed: true,
        derailed: false,
        misses: addMiss(state.misses, "many-to-many-junction"),
        feedback: { code: "junction-jam", tone: "bad" },
      };
    }
    return state;
  }

  if (state.stage === 3) {
    const isReaderPair = from === "loans.reader_id" && to === "readers.id";
    const isBookPair = from === "loans.book_id" && to === "books.id";

    if (isReaderPair || isBookPair) {
      if (hasConnection(state.connections, from, to)) {
        return {
          ...state,
          feedback: { code: "recall-already-connected", tone: "info" },
        };
      }
      const nextConnections = [...state.connections, { from, to }];
      const done =
        hasConnection(nextConnections, "loans.reader_id", "readers.id") &&
        hasConnection(nextConnections, "loans.book_id", "books.id");
      const code: ErdOutcomeCode = done
        ? "recall-all-ok"
        : isReaderPair
          ? "recall-reader-ok"
          : "recall-book-ok";
      return {
        ...state,
        connections: nextConnections,
        derailed: false,
        jammed: false,
        reverseFlashPort: null,
        stageSolved: done,
        feedback: { code, tone: "good" },
      };
    }

    const directReadersBooks =
      (fromStation === "readers" && toStation === "books") ||
      (fromStation === "books" && toStation === "readers");
    if (directReadersBooks) {
      return {
        ...state,
        jammed: true,
        derailed: false,
        reverseFlashPort: null,
        misses: addMiss(state.misses, "library-recall"),
        feedback: { code: "recall-direct-jam", tone: "bad" },
      };
    }

    if ((fromStation === "readers" || fromStation === "books") && toStation === "loans") {
      return {
        ...state,
        derailed: true,
        jammed: false,
        reverseFlashPort: fromStation === "readers" ? "readers.id" : "books.id",
        misses: addMiss(state.misses, "library-recall"),
        feedback: { code: "recall-reverse", tone: "bad" },
      };
    }

    return {
      ...state,
      derailed: false,
      jammed: false,
      reverseFlashPort: null,
      misses: addMiss(state.misses, "library-recall"),
      feedback: { code: "recall-wrong-target", tone: "bad" },
    };
  }

  return state;
}

/** Places the order_items junction station between orders and products in Stage 2. */
export function placeJunctionStation(state: ErdGameState): ErdGameState {
  if (state.finished || state.stage !== 1 || state.junctionPlaced) return state;
  return {
    ...state,
    junctionPlaced: true,
    jammed: false,
    derailed: false,
    reverseFlashPort: null,
    connections: [
      { from: "order_items.order_id", to: "orders.id" },
      { from: "order_items.product_id", to: "products.id" },
    ],
    stageSolved: true,
    feedback: { code: "junction-ok", tone: "good" },
  };
}

/** Sets the ON DELETE switch lever in Stage 3. Only RESTRICT keeps order history safe. */
export function selectDeleteAction(state: ErdGameState, action: DeleteAction): ErdGameState {
  if (state.finished || state.stage !== 2) return state;

  if (action === "restrict") {
    return {
      ...state,
      deleteChoice: "restrict",
      stageSolved: true,
      feedback: { code: "delete-restrict-ok", tone: "good" },
    };
  }

  const shouldMiss = state.deleteChoice !== action;
  return {
    ...state,
    deleteChoice: action,
    stageSolved: false,
    misses: shouldMiss ? addMiss(state.misses, "on-delete-policy") : state.misses,
    feedback: {
      code: action === "cascade" ? "delete-cascade-warn" : "delete-set-null-warn",
      tone: "bad",
    },
  };
}

/** Moves to the next stage once solved, or finishes the game on Stage 4. */
export function advanceStage(state: ErdGameState): ErdGameState {
  if (state.finished || !state.stageSolved) return state;

  if (state.stage === 3) {
    return {
      ...state,
      finished: true,
    };
  }

  return {
    ...state,
    stage: (state.stage + 1) as StageIndex,
    connections: [],
    junctionPlaced: false,
    deleteChoice: null,
    derailed: false,
    jammed: false,
    reverseFlashPort: null,
    stageSolved: false,
    feedback: null,
  };
}

export function toErdResults(state: ErdGameState): PlayResult[] {
  return ERD_QUESTION_KEYS.map((key) => ({
    key,
    misses: Math.min(MAX_MISSES, state.misses[key]),
  }));
}
