import { describe, expect, it } from "vitest";
import {
  findNearestPort,
  getStageLayout,
  isPointInDropZone,
  leverActionAtX,
  railPath,
  type StationBox,
} from "@/features/play/erd-stations-layout";
import {
  advanceStage,
  availablePortsForStage,
  connectPorts,
  createInitialErdState,
  currentQuestionKey,
  ERD_QUESTION_KEYS,
  placeJunctionStation,
  selectDeleteAction,
  stationOf,
  toErdResults,
  type StageIndex,
} from "@/features/play/erd-stations-rules";
import { ERD_TEXTS } from "@/features/play/erd-stations-texts";

function boxesOverlap(a: StationBox, b: StationBox): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

describe("luật chơi Nối ga (erd-stations)", () => {
  it("chặng 1: kéo ngược khóa ngoại làm trật ray và hiện đúng câu giải thích", () => {
    const start = createInitialErdState();
    const reversed = connectPorts(start, "users.id", "orders.id");
    expect(reversed.derailed).toBe(true);
    expect(reversed.reverseFlashPort).toBe("users.id");
    expect(reversed.stageSolved).toBe(false);
    expect(reversed.misses["fk-many-side"]).toBe(1);
    expect(reversed.feedback?.code).toBe("fk-reverse");
    expect(ERD_TEXTS.vi.outcomes["fk-reverse"]).toBe(
      "Một ô chỉ chứa được một đơn. Khóa ngoại phải nằm ở phía nhiều.",
    );

    const wrongCol = connectPorts(reversed, "orders.id", "users.id");
    expect(wrongCol.feedback?.code).toBe("fk-wrong-column");
    expect(wrongCol.misses["fk-many-side"]).toBe(2);

    const wrongTable = connectPorts(wrongCol, "orders.user_id", "products.id");
    expect(wrongTable.feedback?.code).toBe("fk-wrong-table");
    expect(wrongTable.misses["fk-many-side"]).toBe(3);

    const solved = connectPorts(wrongTable, "orders.user_id", "users.id");
    expect(solved.stageSolved).toBe(true);
    expect(solved.derailed).toBe(false);
    expect(solved.connections).toEqual([{ from: "orders.user_id", to: "users.id" }]);
  });

  it("thả cùng một ga không bị tính là sai", () => {
    const start = createInitialErdState();
    const same = connectPorts(start, "orders.id", "orders.user_id");
    expect(same.misses["fk-many-side"]).toBe(0);
    expect(same.feedback?.code).toBe("same-station");
    expect(stationOf("orders.user_id")).toBe("orders");
    expect(availablePortsForStage(0)).toContain("orders.user_id");
  });

  it("chặng 2: nối thẳng orders và products làm dồn cục; kéo order_items vào giữa thì thông", () => {
    let state = connectPorts(createInitialErdState(), "orders.user_id", "users.id");
    state = advanceStage(state);
    expect(state.stage).toBe(1);
    expect(currentQuestionKey(state.stage)).toBe("many-to-many-junction");

    const jammed = connectPorts(state, "orders.id", "products.id");
    expect(jammed.jammed).toBe(true);
    expect(jammed.stageSolved).toBe(false);
    expect(jammed.misses["many-to-many-junction"]).toBe(1);
    expect(jammed.feedback?.code).toBe("junction-jam");

    const jammedReverse = connectPorts(jammed, "products.id", "orders.id");
    expect(jammedReverse.misses["many-to-many-junction"]).toBe(2);

    const placed = placeJunctionStation(jammedReverse);
    expect(placed.junctionPlaced).toBe(true);
    expect(placed.jammed).toBe(false);
    expect(placed.stageSolved).toBe(true);
    expect(placed.connections).toEqual([
      { from: "order_items.order_id", to: "orders.id" },
      { from: "order_items.product_id", to: "products.id" },
    ]);
  });

  it("chặng 3: thử cả 3 chính sách ON DELETE, chỉ RESTRICT giữ lịch sử", () => {
    let state = connectPorts(createInitialErdState(), "orders.user_id", "users.id");
    state = advanceStage(state);
    state = placeJunctionStation(state);
    state = advanceStage(state);
    expect(state.stage).toBe(2);

    const cascade = selectDeleteAction(state, "cascade");
    expect(cascade.stageSolved).toBe(false);
    expect(cascade.misses["on-delete-policy"]).toBe(1);
    expect(cascade.feedback?.code).toBe("delete-cascade-warn");

    // Pressing the same wrong choice twice should not double-count.
    const cascadeAgain = selectDeleteAction(cascade, "cascade");
    expect(cascadeAgain.misses["on-delete-policy"]).toBe(1);

    const setNull = selectDeleteAction(cascadeAgain, "set-null");
    expect(setNull.stageSolved).toBe(false);
    expect(setNull.misses["on-delete-policy"]).toBe(2);
    expect(setNull.feedback?.code).toBe("delete-set-null-warn");

    const restrict = selectDeleteAction(setNull, "restrict");
    expect(restrict.stageSolved).toBe(true);
    expect(restrict.feedback?.code).toBe("delete-restrict-ok");
    expect(restrict.misses["on-delete-policy"]).toBe(2);
  });

  it("chặng 4: tự nhớ thư viện cần nối đủ 2 khóa ngoại ở loans", () => {
    let state = connectPorts(createInitialErdState(), "orders.user_id", "users.id");
    state = advanceStage(state);
    state = placeJunctionStation(state);
    state = advanceStage(state);
    state = selectDeleteAction(state, "restrict");
    state = advanceStage(state);
    expect(state.stage).toBe(3);

    const directJam = connectPorts(state, "readers.id", "books.id");
    expect(directJam.jammed).toBe(true);
    expect(directJam.misses["library-recall"]).toBe(1);

    const reversed = connectPorts(directJam, "readers.id", "loans.reader_id");
    expect(reversed.derailed).toBe(true);
    expect(reversed.misses["library-recall"]).toBe(2);

    const wrongTarget = connectPorts(reversed, "loans.reader_id", "books.id");
    expect(wrongTarget.misses["library-recall"]).toBe(3);
    expect(wrongTarget.feedback?.code).toBe("recall-wrong-target");

    const oneDone = connectPorts(wrongTarget, "loans.reader_id", "readers.id");
    expect(oneDone.stageSolved).toBe(false);
    expect(oneDone.feedback?.code).toBe("recall-reader-ok");

    const duplicate = connectPorts(oneDone, "loans.reader_id", "readers.id");
    expect(duplicate.feedback?.code).toBe("recall-already-connected");
    expect(duplicate.misses["library-recall"]).toBe(3);

    const allDone = connectPorts(duplicate, "loans.book_id", "books.id");
    expect(allDone.stageSolved).toBe(true);
    expect(allDone.feedback?.code).toBe("recall-all-ok");

    const finished = advanceStage(allDone);
    expect(finished.finished).toBe(true);
    expect(toErdResults(finished)).toEqual([
      { key: "fk-many-side", misses: 0 },
      { key: "many-to-many-junction", misses: 0 },
      { key: "on-delete-policy", misses: 0 },
      { key: "library-recall", misses: 3 },
    ]);
  });

  it("giới hạn số lần sai ở 99 và giữ không gạch ngang dài trong chữ vi/en", () => {
    let state = createInitialErdState();
    for (let i = 0; i < 120; i++) state = connectPorts(state, "users.id", "orders.id");
    expect(toErdResults(state).find((r) => r.key === "fk-many-side")?.misses).toBe(99);
    expect(toErdResults(state).map((r) => r.key)).toEqual([...ERD_QUESTION_KEYS]);

    for (const locale of ["vi", "en"] as const) {
      const serialized = JSON.stringify(ERD_TEXTS[locale]);
      expect(serialized).not.toContain("\u2014");
    }
  });
});

describe("bố cục sân ga ERD", () => {
  for (const compact of [false, true]) {
    for (const stage of [0, 1, 2, 3] as StageIndex[]) {
      it(`không chồng lấn nhà ga ở chặng ${stage} (gọn: ${compact})`, () => {
        const layout = getStageLayout(stage, compact);
        for (let i = 0; i < layout.stations.length; i++) {
          const a = layout.stations[i]!;
          expect(a.x).toBeGreaterThanOrEqual(0);
          expect(a.y).toBeGreaterThanOrEqual(0);
          expect(a.x + a.w).toBeLessThanOrEqual(layout.width);
          expect(a.y + a.h).toBeLessThanOrEqual(layout.height);
          for (let j = i + 1; j < layout.stations.length; j++) {
            expect(boxesOverlap(a, layout.stations[j]!)).toBe(false);
          }
        }
        if (layout.junctionDock) {
          expect(layout.junctionDock.x + layout.junctionDock.w).toBeLessThanOrEqual(layout.width);
          expect(layout.junctionDock.y + layout.junctionDock.h).toBeLessThanOrEqual(layout.height);
        }
      });
    }
  }

  it("nhận đúng cổng gần nhất, vùng thả và nấc cần gạt", () => {
    const s0 = getStageLayout(0, false);
    const target = s0.ports.find((p) => p.id === "users.id")!;
    expect(findNearestPort(s0.ports, target.x + 8, target.y - 6, 30, "orders.user_id")?.id).toBe("users.id");
    expect(findNearestPort(s0.ports, 0, 0, 10)).toBeNull();

    const s1 = getStageLayout(1, false);
    expect(isPointInDropZone(s1.dropZone!, s1.dropZone!.x + 40, s1.dropZone!.y + 40)).toBe(true);
    expect(isPointInDropZone(s1.dropZone!, 0, 0, 0)).toBe(false);

    const s2 = getStageLayout(2, false);
    expect(leverActionAtX(s2.lever!, s2.lever!.stops[0]!.x)).toBe("restrict");
    expect(leverActionAtX(s2.lever!, s2.lever!.stops[1]!.x)).toBe("cascade");
    expect(leverActionAtX(s2.lever!, s2.lever!.stops[2]!.x)).toBe("set-null");

    expect(railPath(10, 20, 110, 60)).toContain("M 10.0 20.0 C");
  });
});
