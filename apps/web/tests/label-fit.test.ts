import { describe, expect, it } from "vitest";
import { fitLabels, stackLabels, type LabelSpot } from "@/features/journey/label-fit";

const spot = (center: number, top = 0): LabelSpot => ({ center, top, full: { width: 100, height: 40 }, short: { width: 40, height: 20 } });

describe("nhãn ga trên bản đồ", () => {
  it("đủ chỗ thì nhãn nào cũng đầy đủ", () => {
    expect(fitLabels([spot(0), spot(110), spot(220)], [1], [])).toEqual(["full", "full", "full"]);
  });

  it("thiếu chỗ thì chỉ ga đang học giữ tên, các ga khác cùng rút gọn", () => {
    expect(fitLabels([spot(0), spot(80), spot(160), spot(400)], [1], [])).toEqual(["short", "full", "short", "short"]);
  });

  it("rút gọn vẫn đè thì nhường ga đang rê và ga đang học", () => {
    expect(fitLabels([spot(0), spot(20), spot(300)], [1], [])).toEqual(["hidden", "full", "short"]);
    expect(fitLabels([spot(0), spot(20), spot(300)], [0, 1], [])).toEqual(["full", "hidden", "short"]);
  });

  it("không đè lên lời mời; ga ngoài tầm nhìn không chiếm chỗ; không rê ga nào thì -1", () => {
    const hint = { left: -50, top: 0, width: 100, height: 30 };
    expect(fitLabels([spot(0), spot(200)], [-1], [hint])).toEqual(["hidden", "short"]);
    expect(fitLabels([spot(0), null, spot(110)], [-1, 0], [])).toEqual(["full", "hidden", "full"]);
  });

  it("nhãn sân ga lùi xuống dưới nhãn nó đè lên, không nhãn nào mất", () => {
    const at = (left: number, top: number) => ({ left, top, width: 100, height: 40 });
    expect(stackLabels([at(0, 50), at(110, 40), at(180, 30)])).toEqual([50, 40, 84]);
  });
});
