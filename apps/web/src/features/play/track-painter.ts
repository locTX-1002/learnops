import { drawCar, drawEngine, drawFigure, paletteOf, Pen, type Palette } from "./track-figures";
import { FIRST_GAP, GAP, gapAt, heightOf, LEVEL, PLATFORM, SPACING, type TrackGame } from "./track-game";
import { STEPS, toneLevel, toneSpan, type Round, type Tone } from "./tones";

export interface SceneLabels {
  high: string;
  low: string;
  firstStation: string;
  lastStation: string;
}
export interface View {
  width: number;
  height: number;
  ratio: number;
}

const RED = "#c8261c";
const RAMP = 90;
const lerp = (from: number, to: number, share: number) => from + (to - from) * share;
/** Số ngẫu nhiên cố định theo vị trí, để cây và núi không nhảy chỗ giữa hai khung hình. */
const spread = (seed: number) => {
  const value = Math.sin(seed * 127.1) * 43758.5;
  return value - Math.floor(value);
};
/** Khoảng cách từ khe gần nhất bên trái, để không trồng cây lên khe và nhà ga. */
const afterGap = (x: number) => (((x - FIRST_GAP) % SPACING) + SPACING) % SPACING;

/** Cỡ cảnh trên màn hình: đủ chỗ cho cả khe lẫn bậc cao nhất. */
export function sceneFrame({ width, height }: View, zoom = 1) {
  // Trên khung hẹp, lấy mốc 560 để thấy cả đầu tàu lẫn chòi đón hai bên khe núi.
  const baseWidth = width < 480 ? 540 : 420;
  const scale = Math.min(width / baseWidth, height / 390) * zoom;
  const ground = height * 0.67 + (zoom - 1) * height * 0.45;
  return { scale, ground };
}

export function paintScene(g: CanvasRenderingContext2D, game: TrackGame, view: View, isNight: boolean, labels: SceneLabels, font: string) {
  const palette = paletteOf(isNight);
  const pen = new Pen(g, font);
  const { scale, ground } = sceneFrame(view, game.zoom);
  const shakeX = game.still || game.shake <= 0 ? 0 : Math.sin(game.now * 0.09) * game.shake;
  const shakeY = game.still || game.shake <= 0 ? 0 : Math.cos(game.now * 0.13) * game.shake * 0.6;
  const half = view.width / scale / 2 + 60;
  const [left, right] = [game.camera - half, game.camera + half];
  const bottom = (view.height - ground) / scale + 20;

  g.setTransform(view.ratio, 0, 0, view.ratio, 0, 0);
  paintSky(pen, palette, view, ground);
  g.setTransform(scale * view.ratio, 0, 0, scale * view.ratio, (view.width / 2 - game.camera * scale + shakeX) * view.ratio, (ground + shakeY) * view.ratio);

  paintFar(pen, palette, game.camera, half, ground / scale);
  paintWater(pen, palette, left, right, bottom, game.still ? 0 : game.now);
  paintLand(pen, palette, game.rounds, left, right, bottom);
  paintStations(pen, game, left, right, labels);
  paintRails(pen, palette, game, left, right);
  if (game.mode === "draw") paintBoard(pen, palette, game, labels);
  for (const bit of game.bits) pen.placed(bit.x, bit.y, 1, bit.y / 30, () => pen.box(-7, -2, 14, 4, 1, bit.kind % 4 ? palette.wood : palette.rail));
  for (const spark of game.sparks) {
    g.globalAlpha = Math.max(0, 1 - spark.age / 0.6);
    pen.dot(spark.x, spark.y, 4.2 * (1 - spark.age * 0.8), "#ffc93d");
  }
  g.globalAlpha = 1;
  for (const puff of game.smoke) {
    g.globalAlpha = Math.max(0, 0.62 - puff.age / 3);
    pen.dot(puff.x, puff.y, (6 + puff.age * 13) * puff.size, palette.steam);
  }
  g.globalAlpha = 1;
  paintTrain(pen, palette, game);
}

function paintSky(pen: Pen, palette: Palette, { width, height }: View, ground: number) {
  const sky = pen.g.createLinearGradient(0, 0, 0, ground);
  palette.sky.forEach((color, index) => sky.addColorStop(index / 2, color));
  pen.g.fillStyle = sky;
  pen.g.fillRect(0, 0, width, height);
  const size = Math.min(width, height);
  pen.dot(width * 0.76, ground * 0.42, size * 0.14, `${palette.sun}30`);
  pen.dot(width * 0.76, ground * 0.42, size * 0.075, palette.sun);
  if (palette.isNight) for (let star = 0; star < 60; star++) pen.dot(spread(star) * width, spread(star + 99) * ground * 0.6, 0.6 + spread(star + 7), "#fff9");
}

/** Mây, ba dãy núi và rừng xa trôi chậm hơn tàu. */
function paintFar(pen: Pen, palette: Palette, camera: number, half: number, sky: number) {
  const layer = (follow: number, gap: number, draw: (x: number, seed: number) => void) => {
    const shift = camera * follow;
    for (let seed = Math.floor((camera - half - shift) / gap) - 1; seed * gap + shift < camera + half + gap; seed++) draw(seed * gap + shift, seed);
  };
  layer(0.88, 420, (at, seed) => {
    const [x, y] = [at + spread(seed) * 160, -sky * (0.55 + 0.25 * spread(seed + 3))];
    for (const [dx, dy, radius] of [[0, 0, 26], [28, 6, 20], [-28, 8, 18], [56, 12, 12]]) pen.dot(x + dx, y + dy, radius * 1.4, palette.cloud, radius * 0.6);
  });
  const ridges: [number, number, number, number, string, number][] = [
    [0.88, -70, 150, 170, palette.far, 5],
    [0.74, -34, 90, 130, palette.mid, 31],
    [0.5, -8, 56, 150, palette.hill, 77],
  ];
  for (const [follow, base, height, gap, color, salt] of ridges) {
    const { g } = pen;
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(camera - half - gap, 400);
    layer(follow, gap, (x, seed) => {
      const top = base - height * spread(seed + salt);
      g.quadraticCurveTo(x - gap * 0.5, top - height * 0.25 * spread(seed * 3 + salt), x, top);
    });
    g.lineTo(camera + half + gap, 400);
    g.fill();
  }
  layer(0.5, 70, (x, seed) => {
    if (spread(seed + 5) > 0.35) paintTree(pen, palette, x + spread(seed) * 40, 14, 0.55 + spread(seed + 2) * 0.4, spread(seed + 9) > 0.78);
  });
}

function paintTree(pen: Pen, palette: Palette, x: number, y: number, size: number, isRound: boolean) {
  if (isRound) {
    pen.box(x - 2.5 * size, y - 16 * size, 5 * size, 17 * size, 1, palette.wood);
    pen.dot(x, y - 30 * size, 17 * size, palette.round);
    pen.dot(x - 4 * size, y - 35 * size, 11 * size, palette.roundLight);
    return;
  }
  pen.box(x - 2.5 * size, y - 10 * size, 5 * size, 11 * size, 1, palette.wood);
  for (const [low, high, wide] of [[8, 34, 17], [24, 50, 14], [40, 68, 10]]) {
    pen.shape(palette.pine, [x - wide * size, y - low * size], [x, y - high * size], [x + wide * size, y - low * size]);
    pen.shape(palette.pineLight, [x - wide * size, y - low * size], [x, y - high * size], [x - wide * 0.1 * size, y - low * size]);
  }
}

function paintWater(pen: Pen, palette: Palette, left: number, right: number, bottom: number, now: number) {
  pen.g.fillStyle = palette.water;
  pen.g.fillRect(left, 96, right - left, bottom);
  for (let seed = Math.floor(left / 50); seed < right / 50; seed++) {
    const x = seed * 50 + Math.sin(now / 700 + seed) * 8;
    const y = 106 + spread(seed) * 40;
    pen.line(palette.wave, 2, [x, y], [x + 16 + spread(seed + 4) * 16, y]);
  }
}

function paintLand(pen: Pen, palette: Palette, rounds: Round[], left: number, right: number, bottom: number) {
  let from = left;
  rounds.forEach((_, index) => {
    paintPlateau(pen, palette, Math.max(left, from), gapAt(index) - 6, left, right, bottom);
    from = gapAt(index) + GAP + 6;
  });
  paintPlateau(pen, palette, Math.max(left, from), right, left, right, bottom);
  for (let seed = Math.floor(left / 120); seed < right / 120; seed++) {
    const x = seed * 120 + spread(seed) * 60;
    const after = afterGap(x);
    if ((after > GAP + 260 && after < 950) || x < 380) paintTree(pen, palette, x, 8, 0.8 + spread(seed + 1) * 0.5, spread(seed + 6) > 0.6);
  }
}

function paintPlateau(pen: Pen, palette: Palette, from: number, to: number, left: number, right: number, bottom: number) {
  if (to < left || from > right || to <= from) return;
  const { g } = pen;
  pen.shape(palette.cliff, [from, 8], [to, 8], [to + (to < right ? 26 : 0), bottom], [from - (from > left ? 26 : 0), bottom]);
  pen.shape(palette.cliffShade, [from, 44], [to, 44], [to + 20, bottom], [from - 20, bottom]);
  for (let seed = Math.ceil(from / 64); seed < to / 64; seed++) {
    pen.dot(seed * 64 + spread(seed) * 30 + 8, 72 + spread(seed + 3) * (bottom - 90), 5 + spread(seed + 8) * 9, palette.cliff, 3 + spread(seed + 8) * 5);
  }
  g.fillStyle = palette.grass;
  g.beginPath();
  g.moveTo(from - 7, 6);
  g.lineTo(to + 7, 6);
  for (let x = to + 7; x > from - 7; x -= 22) g.quadraticCurveTo(x - 6, 36 + spread(Math.round(x / 22)) * 12, Math.max(from - 7, x - 22), 24);
  g.fill();
  pen.box(from - 4, 4, to - from + 8, 8, 3, palette.grassEdge);
}

function paintRoof(pen: Pen, x: number, width: number, sign?: string) {
  pen.box(x - width / 2, -10, width, 18, 2, "#d9d0b8");
  pen.box(x - width / 2, -12, width, 4, 1, "#f2c14b");
  for (const post of [-width / 2 + 8, width / 2 - 14]) pen.box(x + post, -78, 5, 68, 1, "#7a5a42");
  pen.shape("#a5342a", [x - width / 2 - 12, -74], [x + width / 2 + 12, -74], [x + width / 2 - 6, -98], [x - width / 2 + 6, -98]);
  if (!sign) return;
  pen.g.font = `700 17px ${pen.font}`;
  const wide = pen.g.measureText(sign).width + 40;
  pen.box(x - wide / 2, -122, wide, 26, 4, "#14262c");
  pen.text(sign, x, -103, 17, "#fff6e4");
}

function paintStations(pen: Pen, game: TrackGame, left: number, right: number, labels: SceneLabels) {
  paintRoof(pen, -20, 250, labels.firstStation);
  const last = game.finalStop - 40;
  if (last < right + 300) paintRoof(pen, last, 300, labels.lastStation);
  game.rounds.forEach((round, index) => {
    const x = gapAt(index) + PLATFORM;
    if (x < left - 150 || x > right + 150) return;
    paintRoof(pen, x, 116);
    if (index === game.index && game.mode === "oops") {
      drawFigure(pen, game.greeter!, x, -12, 1.05, game.still ? 0 : Math.sin(game.now / 90) * 0.05);
    } else if (index === game.index ? !game.boarding : index > game.index && round.kind === "learn") {
      if (round.kind === "hear") paintCrate(pen, x);
      else drawFigure(pen, round.tone, x, -12, 1.05);
    }
  });
}

/** Khe nghe: chưa cho biết ai đang chờ. */
function paintCrate(pen: Pen, x: number) {
  pen.box(x - 16, -48, 32, 36, 6, "#8a5a3a");
  pen.text("?", x, -21, 26, "#fff6e4");
}

function paintRails(pen: Pen, palette: Palette, game: TrackGame, left: number, right: number) {
  let from = left;
  game.rounds.forEach((round, index) => {
    const gap = gapAt(index);
    paintTrack(pen, palette, from, round.line ? gap - RAMP : gap - 4, () => 0);
    if (round.line) paintBridge(pen, palette, game, gap, index === game.index ? game.built : 1);
    from = gap + GAP + (round.line ? RAMP : 4);
  });
  paintTrack(pen, palette, from, right, () => 0);
}

function paintTrack(pen: Pen, palette: Palette, from: number, to: number, height: (x: number) => number) {
  if (to <= from) return;
  const { g } = pen;
  g.lineCap = "butt";
  g.lineJoin = "round";
  for (let x = Math.ceil(from / 13) * 13; x <= to; x += 13) pen.line(palette.wood, 4, [x - 1, height(x) + 1], [x - 1, height(x) + 7]);
  g.strokeStyle = palette.rail;
  g.lineWidth = 3.2;
  g.beginPath();
  for (let x = from; x < to; x += 6) g.lineTo(x, height(x));
  g.lineTo(to, height(to));
  g.stroke();
}

function paintBridge(pen: Pen, palette: Palette, game: TrackGame, gap: number, built: number) {
  const end = gap - RAMP + (GAP + 2 * RAMP) * built;
  const deck = Math.min(end, gap + GAP);
  const top = (x: number) => game.trackY(x);
  pen.g.lineCap = "round";
  for (let x = gap + 10; x <= deck; x += 30) {
    pen.line(palette.wood, 5, [x, top(x) + 5], [x - 4, 122]);
    if (x + 30 > deck) continue;
    const highest = Math.max(top(x), top(x + 30)) + 14;
    for (let low = 112; low - 36 > highest; low -= 36) {
      pen.line(palette.wood, 1.8, [x - 2, low], [x + 28, low - 36]);
      pen.line(palette.wood, 1.8, [x - 2, low - 36], [x + 28, low]);
    }
  }
  for (const [from, to] of [[gap - RAMP, gap], [gap + GAP, gap + GAP + RAMP]]) {
    const until = Math.min(end, to);
    if (until <= from) continue;
    const slope: [number, number][] = [[from, 12]];
    for (let x = from; x <= until; x += 6) slope.push([x, top(x) + 6]);
    pen.shape(palette.cliff, ...slope, [until, 12]);
  }
  paintTrack(pen, palette, gap - RAMP, end, top);
}

/** Bảng năm bậc cao độ để kẻ nét lên. */
function paintBoard(pen: Pen, palette: Palette, game: TrackGame, labels: SceneLabels) {
  const gap = gapAt(game.index);
  const { round, stroke } = game;
  pen.box(gap, -LEVEL * 4 - 30, GAP, LEVEL * 4 + 34, 10, palette.board);
  for (let level = 0; level < 5; level++) pen.line(palette.boardLine, 1.2, [gap + 8, -level * LEVEL - 4], [gap + GAP - 8, -level * LEVEL - 4]);
  pen.text(labels.high, gap + 10, -LEVEL * 4 - 14, 14, palette.boardInk, "left");
  pen.text(labels.low, gap + 10, -9, 14, palette.boardInk, "left");
  if (stroke) {
    pen.g.lineCap = "round";
    pen.g.lineJoin = "round";
    const clamped = stroke.map(([x, y]): [number, number] => [x, Math.max(-LEVEL * 4 - 14, Math.min(4, y))]);
    pen.line("#ffc93d80", 13, ...clamped);
    pen.line(RED, 7, ...clamped);
  } else if (round.kind === "learn" || game.helped) paintPattern(pen, game, gap, round.tone);
  else if (round.kind === "hear" && game.demo) {
    for (let bar = 0; bar < 5; bar++) {
      const height = 6 + Math.abs(Math.sin(game.now / 90 + bar)) * 22;
      pen.box(gap + GAP / 2 - 30 + bar * 13, -LEVEL * 2 - height / 2 - 4, 7, height, 3, RED);
    }
  }
}

function paintPattern(pen: Pen, game: TrackGame, gap: number, tone: Tone) {
  const { g } = pen;
  const [from, to] = toneSpan(tone);
  const y = (share: number) => heightOf(toneLevel(tone, share)) - 4;
  g.lineCap = "round";
  g.setLineDash([1, 13]);
  g.lineDashOffset = game.still ? 0 : -game.now / 40;
  pen.line(RED, 5, ...Array.from({ length: STEPS + 1 }, (_, step): [number, number] => {
    const share = lerp(from, to, step / STEPS);
    return [gap + GAP * share, y(share)];
  }));
  g.setLineDash([]);
  const run = (game.now / 1500) % 1.35;
  if (game.still || run >= 1) return;
  const share = lerp(from, to, run);
  pen.dot(gap + GAP * share, y(share), 11, `${RED}55`);
  pen.dot(gap + GAP * share, y(share), 6.5, RED);
}

function paintTrain(pen: Pen, palette: Palette, game: TrackGame) {
  const bob = game.still ? 0 : Math.sin(game.head * 0.08) * 1.4;
  const onTrack = (x: number, draw: () => void) => {
    const [back, front] = [game.trackY(x - 24), game.trackY(x + 24)];
    pen.placed(x, (back + front) / 2 + bob, 1, Math.atan2(front - back, 48), draw);
  };
  game.cars
    .map((car, index) => ({ ...car, isBoarding: index === 0 && !!game.boarding }))
    .reverse()
    .forEach((car) => onTrack(game.head - car.offset, () => drawCar(pen, palette, car.tone, car.isBoarding, game.head)));
  onTrack(game.head, () => drawEngine(pen, palette, game.head));
  if (!game.boarding) return;
  const { from, tone, x } = game.boarding;
  const raw = game.still ? 1 : Math.max(0, Math.min(1, (game.now - from) / 900));
  const seat = game.head - game.cars[0].offset - 2;
  if (raw < 0.2) {
    // Anticipation crouch before leaping into the carriage.
    const squat = 1 - Math.sin((raw / 0.2) * Math.PI) * 0.18;
    pen.g.save();
    pen.g.translate(x, -12);
    pen.g.scale(1 / squat, squat);
    drawFigure(pen, tone, 0, 0, 1.05, 0);
    pen.g.restore();
    return;
  }
  const share = Math.min(1, (raw - 0.2) / 0.65);
  const settle = raw > 0.85 ? Math.sin(((raw - 0.85) / 0.15) * Math.PI) * 0.12 : 0;
  const tilt = share < 1 ? Math.sin(share * Math.PI * 2) * 0.28 : 0;
  const hop = Math.sin(share * Math.PI) * 76;
  const stretch = share < 1 ? 1 + Math.sin(share * Math.PI) * 0.14 : 1 - settle;
  pen.g.save();
  pen.g.translate(lerp(x, seat, share), lerp(-12, -19, share) - hop);
  pen.g.rotate(tilt);
  pen.g.scale(1 / stretch, stretch);
  drawFigure(pen, tone, 0, 0, lerp(1.05, 0.95, share), 0);
  pen.g.restore();
}
