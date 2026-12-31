import { askAgain, firstRounds, lineFromStroke, readLine, STEPS, toneLevel, toneLine, toneSpan, type Point, type Reading, type Round, type Tone } from "./tones";
import { TONE_WORDS } from "./tone-texts";
import type { TrackSound } from "./track-sound";

/** Đơn vị trong cảnh: khe rộng 320, mỗi bậc cao độ 36, hai khe cách nhau 1000. */
export const GAP = 320;
export const LEVEL = 36;
export const SPACING = 1000;
export const FIRST_GAP = 520;
export const gapAt = (round: number) => FIRST_GAP + round * SPACING;
/** Sân đón nằm sau khe. */
export const PLATFORM = GAP + 123;
const RAMP = 90;
const STOP_BEFORE = 112;
const COACH = 92;
const CAR = 80;

export type Mode = "start" | "travel" | "draw" | "build" | "ride" | "board" | "oops" | "back" | "home" | "end";
export type Message =
  | { key: "first" | "dotted" | "free" | "short" | "low" | "hump" }
  | { key: "right"; want: Tone }
  | { key: "wrong"; want: Tone; got: Tone };

/** Phần React cần biết; cảnh thì đọc thẳng từ TrackGame. */
export interface TrackView {
  mode: Mode;
  round: Round;
  message: Message | null;
  /** Đã sai ở khe này, nên được xem nét mẫu và nghe lại. */
  helped: boolean;
}
export interface Car {
  tone: Tone | null;
  offset: number;
  wanted: number;
}
interface Puff {
  x: number;
  y: number;
  age: number;
  size: number;
  drift: number;
}
interface Bit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  kind: number;
}
interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
}

const lerp = (from: number, to: number, share: number) => from + (to - from) * share;
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const ease = (share: number) => {
  const t = clamp(share, 0, 1);
  return t * t * (3 - 2 * t);
};
export const heightOf = (level: number) => -(level - 1) * LEVEL;

export class TrackGame {
  mode: Mode = "start";
  rounds: Round[] = firstRounds();
  index = 0;
  misses: Partial<Record<Tone, number>> = {};
  cars: Car[] = [{ tone: null, offset: COACH, wanted: COACH }];
  smoke: Puff[] = [];
  bits: Bit[] = [];
  sparks: Spark[] = [];
  stroke: Point[] | null = null;
  /** Vị trí đầu tàu và máy quay. */
  head = 0;
  camera = 60;
  zoom = 1;
  shake = 0;
  built = 0;
  greeter: Tone | null = null;
  boarding: { from: number; tone: Tone; x: number } | null = null;
  /** Nét mẫu đang chạy; spoken là máy đang đọc từ nên không ngân đè lên. */
  demo: { tone: Tone; from: number; spoken: boolean } | null = null;
  now = 0;
  helped = false;
  private hitStopUntil = 0;
  private speed = 0;
  private since = 0;
  private until = 0;
  private lastPuff = 0;
  private message: Message | null = null;

  constructor(
    private readonly sound: TrackSound,
    /** Máy tắt chuyển động: mọi thứ đổi chỗ ngay. */
    readonly still: boolean,
    private readonly onView: (view: TrackView) => void,
  ) {}

  get round() {
    return this.rounds[this.index];
  }

  view(): TrackView {
    return { mode: this.mode, round: this.round, message: this.message, helped: this.helped };
  }

  start() {
    if (this.mode !== "start") return;
    this.sound.whistle();
    this.enter("travel", null);
  }

  hear() {
    this.sound.wake();
    this.playWord(this.round.tone);
  }

  press(point: Point) {
    if (this.mode !== "draw") return false;
    this.stroke = [point];
    this.demo = null;
    this.sound.stopSaying();
    this.sound.knock(300, 0.03);
    return true;
  }

  drag(point: Point) {
    const last = this.stroke?.at(-1);
    if (!this.stroke || !last) return;
    if (Math.hypot(point[0] - last[0], point[1] - last[1]) > 3) this.stroke.push(point);
    this.sound.sing(clamp(1 - point[1] / LEVEL, 1, 5));
  }

  release() {
    this.sound.hush();
    const stroke = this.stroke;
    this.stroke = null;
    if (!stroke || this.mode !== "draw") return;
    const line = lineFromStroke(stroke.map(([x, y]) => [x, 1 - y / LEVEL]), GAP);
    if (line) this.submit(line, readLine(line));
    else if (this.round.tone === 5) this.submit(toneLine(5), 5);
    else this.enter("draw", { key: "short" });
  }

  cancelStroke() {
    this.stroke = null;
    this.sound.hush();
  }

  /** Kẻ bằng nút hoặc bàn phím. */
  choose(tone: Tone) {
    if (this.mode === "draw") this.submit(toneLine(tone), tone);
  }

  /** Độ cao mặt ray tại x; 0 là mặt đất. */
  trackY(x: number) {
    const index = Math.round((x - FIRST_GAP - GAP / 2) / SPACING);
    const line = this.rounds[index]?.line;
    if (!line) return 0;
    const from = x - gapAt(index);
    const at = (share: number) => {
      const step = clamp(share, 0, 1) * STEPS;
      const left = Math.min(STEPS - 1, Math.floor(step));
      return heightOf(lerp(line[left], line[left + 1], step - left)) - 8;
    };
    if (from < -RAMP || from > GAP + RAMP) return 0;
    if (from < 0) return at(0) * ease((from + RAMP) / RAMP);
    if (from > GAP) return at(1) * (1 - ease((from - GAP) / RAMP));
    return at(from / GAP);
  }

  step(seconds: number, now: number, viewWidth: number) {
    this.now = now;
    if (!this.still && now < this.hitStopUntil) {
      this.shake = Math.max(0, this.shake - seconds * 12);
      return;
    }
    this.advance(seconds);
    this.follow(seconds, viewWidth);
    this.drift(seconds);
    this.playDemo();
  }

  private enter(mode: Mode, message: Message | null = this.message) {
    this.mode = mode;
    this.message = message;
    this.since = this.now;
    this.onView(this.view());
  }

  private wait(milliseconds: number) {
    this.until = this.now + milliseconds;
  }

  private ask() {
    const { kind, tone } = this.round;
    const key = kind !== "learn" ? "free" : this.index === 0 ? "first" : "dotted";
    if (kind !== "recall") this.playWord(tone);
    this.enter("draw", { key });
  }

  private submit(line: number[], reading: Reading) {
    this.demo = null;
    this.sound.hush();
    if (reading === "hump" || reading === "low") {
      this.miss();
      this.crumble(line);
      return this.enter("draw", { key: reading });
    }
    this.round.line = line;
    this.built = 0;
    this.greeter = reading;
    this.sound.knock(240);
    this.enter("build", null);
  }

  private miss() {
    const { tone } = this.round;
    this.misses[tone] = (this.misses[tone] ?? 0) + 1;
    this.helped = true;
    this.rounds = askAgain(this.rounds, this.index);
  }

  private advance(seconds: number) {
    const gap = gapAt(this.index);
    for (const car of this.cars) car.offset = this.still ? car.wanted : lerp(car.offset, car.wanted, Math.min(1, seconds * 4));
    switch (this.mode) {
      case "travel":
        if (this.move(gap - STOP_BEFORE, seconds)) this.ask();
        return;
      case "build":
        this.built = this.still ? 1 : Math.min(1, (this.now - this.since) / 650);
        if (this.built === 1) {
          this.burstSparks(gap + GAP / 2, this.trackY(gap + GAP / 2));
          this.enter("ride");
        }
        return;
      case "ride":
        return this.ride(gap, seconds);
      case "board":
        if (this.now > this.until) this.leave();
        return;
      case "oops":
        if (this.now > this.until) this.enter("back");
        return;
      case "back":
        if (this.move(gap - STOP_BEFORE, seconds, 420)) this.retry();
        return;
      case "home":
        if (this.move(this.finalStop, seconds)) {
          this.sound.whistle();
          this.enter("end", null);
        }
    }
  }

  get finalStop() {
    return gapAt(this.rounds.length - 1) + GAP + 660;
  }

  private ride(gap: number, seconds: number) {
    const isRight = this.greeter === this.round.tone;
    // Đúng thì toa trống dừng ngay chỗ vật đứng; sai thì tàu dừng trước mặt kẻ ra đón, không che mất.
    const arrived = this.move(gap + PLATFORM + (isRight ? COACH : -88), seconds, 300);
    const share = (this.head - gap) / GAP;
    const [from, to] = toneSpan(this.greeter!);
    if (share > from && share < to) this.sound.sing(this.round.line![Math.round(share * STEPS)]);
    else this.sound.hush();
    if (!arrived) return;
    const want = this.round.tone;
    const got = this.greeter!;
    if (isRight) {
      this.cars.forEach((car, index) => (car.wanted = COACH + (index + 1) * CAR));
      this.cars.unshift({ tone: want, offset: COACH, wanted: COACH });
      this.boarding = { from: this.now, tone: want, x: gap + PLATFORM };
      this.sound.knock(520, 0.12);
      this.sound.knock(780, 0.2, 0.11);
      this.wait(1900);
      this.enter("board", { key: "right", want });
    } else {
      this.sound.knock(150, 0.25);
      if (!this.still) {
        this.hitStopUntil = this.now + 60;
        this.shake = 5;
      }
      this.miss();
      this.wait(this.still ? 5000 : 3600);
      this.enter("oops", { key: "wrong", want, got });
    }
  }

  private leave() {
    this.helped = false;
    this.boarding = null;
    this.greeter = null;
    if (this.index === this.rounds.length - 1) return this.enter("home", null);
    this.index++;
    this.enter("travel", null);
  }

  private retry() {
    this.crumble(this.round.line!);
    this.round.line = null;
    this.greeter = null;
    this.ask();
  }

  /** Chạy tới x, chậm dần khi gần tới. Trả true khi đã tới. */
  private move(x: number, seconds: number, fastest = 250) {
    const distance = x - this.head;
    const way = Math.sign(distance);
    const wanted = Math.min(fastest, Math.sqrt(340 * Math.abs(distance)) + 6);
    this.speed = lerp(this.speed, wanted * way, Math.min(1, seconds * 3));
    const next = this.head + this.speed * seconds;
    if (!this.still && (x - next) * way > 0) {
      this.head = next;
      return false;
    }
    this.head = x;
    this.speed = 0;
    return true;
  }

  private follow(seconds: number, viewWidth: number) {
    const middle = gapAt(this.index) + GAP / 2;
    const atGap = middle - Math.min(20, viewWidth * 0.03);
    const nearGap = gapAt(this.index) - STOP_BEFORE - this.head < 330;
    const targets: Partial<Record<Mode, number>> = {
      start: 80,
      travel: nearGap ? atGap : this.head + 60,
      draw: atGap,
      build: atGap,
      back: this.head + 60,
      home: this.head + 20,
      end: this.head + 20,
    };
    const target = targets[this.mode] ?? clamp(this.head - 20, middle, middle + 160);
    this.camera = this.still ? target : lerp(this.camera, target, Math.min(1, seconds * (this.mode === "back" ? 5 : 2.6)));
    // Chỉ phóng to trên khung rộng; trên điện thoại giữ nguyên 1.0 để thấy cả đầu tàu lẫn sân đón bên kia khe.
    const targetZoom = this.mode === "draw" && viewWidth >= 560 ? 1.14 : 1;
    this.zoom = this.still ? targetZoom : lerp(this.zoom, targetZoom, Math.min(1, seconds * 3.8));
    this.shake = this.still ? 0 : Math.max(0, this.shake - seconds * 12);
  }

  private drift(seconds: number) {
    if (!this.still && Math.abs(this.speed) > 30 && this.now - this.lastPuff > 150 && this.smoke.length < 60) {
      this.lastPuff = this.now;
      this.smoke.push({ x: this.head + 17, y: this.trackY(this.head) - 66, age: 0, size: 1, drift: ((this.smoke.length % 5) - 2) * 5 });
    }
    for (const puff of this.smoke) {
      puff.age += seconds;
      puff.y -= seconds * 38;
      puff.x -= seconds * (14 - puff.drift);
    }
    this.smoke = this.smoke.filter(({ age }) => age < 1.9);
    for (const bit of this.bits) {
      bit.vy += seconds * 620;
      bit.x += bit.vx * seconds;
      bit.y += bit.vy * seconds;
    }
    this.bits = this.bits.filter(({ y }) => y < 260);
    for (const spark of this.sparks) {
      spark.age += seconds;
      spark.vy += seconds * 380;
      spark.x += spark.vx * seconds;
      spark.y += spark.vy * seconds;
    }
    this.sparks = this.sparks.filter(({ age }) => age < 0.6);
  }

  private burstSparks(x: number, y: number) {
    if (this.still) return;
    for (let i = 0; i < 10; i++) {
      const spread = (i / 9 - 0.5) * 2;
      this.sparks.push({ x, y, vx: spread * 120, vy: -90 - (i % 3) * 35, age: 0 });
    }
  }

  private crumble(line: number[]) {
    if (this.still) return;
    this.hitStopUntil = this.now + 60;
    this.shake = 4.5;
    for (let step = 0; step <= STEPS; step += 2) {
      this.bits.push({
        x: gapAt(this.index) + (GAP * step) / STEPS,
        y: heightOf(line[step]),
        vx: ((step % 5) - 2) * 14,
        vy: -60 - (step % 7) * 12,
        kind: step,
      });
    }
  }

  private playWord(tone: Tone) {
    const spoken = this.sound.say(TONE_WORDS[tone].han, () => {
      if (this.demo?.spoken) this.demo = { tone, from: this.now, spoken: false };
    });
    this.demo = { tone, from: this.now, spoken };
  }

  private playDemo() {
    if (!this.demo) return;
    const { tone, from, spoken } = this.demo;
    const share = (this.now - from) / (tone === 5 ? 220 : 750);
    if (share > 1) {
      this.demo = null;
      this.sound.hush();
    } else if (!this.stroke && !spoken) this.sound.sing(toneLevel(tone, share));
  }
}
