import { describe, expect, it } from "vitest";
import { askAgain, firstRounds, lineFromStroke, readLine, STEPS, toneLine, toResults, toTrack, type Point, type Tone } from "@/features/play/tones";
import { gapAt, GAP, TrackGame } from "@/features/play/track-game";
import { TrackSound } from "@/features/play/track-sound";

const line = (at: (x: number) => number) => Array.from({ length: STEPS + 1 }, (_, i) => at(i / STEPS));

describe("nhận nét kẻ", () => {
  it.each([1, 2, 3, 4] as Tone[])("nét mẫu của thanh %i được nhận đúng thanh đó", (tone) => {
    expect(readLine(toneLine(tone))).toBe(tone);
  });

  it("nét tay lệch vừa phải vẫn đúng; ngang thấp và lên rồi xuống thì không thuộc thanh nào", () => {
    expect(readLine(line(() => 4))).toBe(1);
    expect(readLine(line((x) => 2 + 2 * x))).toBe(2);
    expect(readLine(line((x) => 4 - 2 * x))).toBe(4);
    expect(readLine(line((x) => 1.5 + 8 * (x - 0.5) ** 2))).toBe(3);
    expect(readLine(line(() => 1.5))).toBe("low");
    expect(readLine(line((x) => 4.5 - 10 * (x - 0.5) ** 2))).toBe("hump");
  });

  it("kẻ từ phải sang trái cũng được; ngắn hơn 45% khe thì trả null", () => {
    const up: Point[] = [[300, 5], [160, 3.5], [20, 2]];
    expect(readLine(lineFromStroke(up, 320)!)).toBe(2);
    expect(lineFromStroke([[0, 3], [140, 3]], 320)).toBeNull();
    expect(lineFromStroke([[0, 9], [320, 9]], 320)!.every((level) => level === 5)).toBe(true);
  });
});

describe("hỏi lại câu sai", () => {
  it("thêm vào cuối khi phía sau chưa có thanh đó, và không thêm mãi", () => {
    const rounds = firstRounds();
    expect(askAgain(rounds, 2)).toBe(rounds);
    const more = askAgain(rounds, 0);
    expect(more.at(-1)).toEqual({ tone: 1, kind: "recall", line: null });
    expect(askAgain(more, 0)).toBe(more);
    expect(askAgain(Array.from({ length: 12 }, () => rounds[0]), 11)).toHaveLength(12);
  });

  it("dữ liệu gửi đi nằm trong giới hạn của API dù chuyến dài nhất", () => {
    const longest = Array.from({ length: 12 }, () => ({ tone: 4 as Tone, kind: "recall" as const, line: toneLine(4) }));
    const track = toTrack(longest);
    expect(track.length).toBe(252);
    expect(track.every((point) => Number.isInteger(point) && point >= 0 && point <= 100)).toBe(true);
    expect(toResults({ 3: 120 })).toEqual([1, 2, 3, 4, 5].map((tone) => ({ key: `ma${tone}`, misses: tone === 3 ? 99 : 0 })));
  });
});

describe.each([false, true])("một chuyến tàu (tắt chuyển động: %s)", (still) => {
  function ride() {
    const game = new TrackGame(new TrackSound(), still, () => undefined);
    let now = 0;
    const until = (mode: string) => {
      for (let i = 0; i < 4000 && game.mode !== mode; i++) game.step(0.04, (now += 40), 500);
      expect(game.mode).toBe(mode);
    };
    game.start();
    return { game, until };
  }

  it("chọn đúng hết thì tới ga sau 8 khe, không sai câu nào", () => {
    const { game, until } = ride();
    for (let i = 0; i < 8; i++) {
      until("draw");
      game.choose(game.round.tone);
    }
    until("end");
    expect(game.misses).toEqual({});
    expect(game.cars).toHaveLength(9);
    expect(toTrack(game.rounds)).toHaveLength(8 * 21);
  });

  it("chọn nhầm thì tàu lùi về trước khe, câu đó được hỏi lại ở cuối", () => {
    const { game, until } = ride();
    until("draw");
    game.choose(4);
    until("oops");
    expect(game.view().message).toEqual({ key: "wrong", want: 1, got: 4 });
    until("draw");
    expect(game.head).toBeLessThan(gapAt(0));
    expect(game.round.line).toBeNull();
    expect(game.misses).toEqual({ 1: 1 });
    expect(game.rounds).toHaveLength(9);
  });

  it("nét ngắn: nhắc lại mà không tính sai, riêng thanh nhẹ thì đúng", () => {
    const { game, until } = ride();
    const short = () => {
      game.press([gapAt(game.index) + GAP * 0.4, -70]);
      game.drag([gapAt(game.index) + GAP * 0.6, -70]);
      game.release();
    };
    until("draw");
    short();
    expect(game.view()).toMatchObject({ mode: "draw", message: { key: "short" } });
    expect(game.misses).toEqual({});
    for (let i = 0; i < 4; i++) {
      until("draw");
      game.choose(game.round.tone);
      until("board");
      until("travel");
    }
    until("draw");
    expect(game.round.tone).toBe(5);
    short();
    until("board");
  });
});
