import type { Tone } from "./tones";

const DAY = {
  sky: ["#7fc0c4", "#cfe3c8", "#f8dfa5"], sun: "#fff4cf", far: "#8fb3a6", mid: "#6d9c7e", hill: "#4f8762",
  grass: "#79a854", grassEdge: "#5f9147", cliff: "#a8714a", cliffShade: "#87563a", water: "#3f8fa0", wave: "#9fd3d6",
  rail: "#36454a", wood: "#8a5a3a", cloud: "#ffffffb0", pine: "#2e6a4c", pineLight: "#3f8159", round: "#e39a3c", roundLight: "#f2b757",
  board: "#fffdf7c8", boardLine: "#14262c30", boardInk: "#14262c", steam: "#fffdf7", isNight: false,
};
export type Palette = typeof DAY;
const NIGHT: Palette = {
  sky: ["#0c1a2b", "#1b3444", "#3c5358"], sun: "#f3ecd0", far: "#20394a", mid: "#1b3a40", hill: "#173a35",
  grass: "#285043", grassEdge: "#1f4238", cliff: "#4d3b38", cliffShade: "#382b2c", water: "#1a4a60", wave: "#5c93a5",
  rail: "#93a5a8", wood: "#6f4d3b", cloud: "#ffffff18", pine: "#12332d", pineLight: "#1a443a", round: "#7d5a35", roundLight: "#9a7040",
  board: "#0c1a2bb0", boardLine: "#ffffff38", boardInk: "#eef1ec", steam: "#b9c6cc", isNight: true,
};
export const paletteOf = (isNight: boolean) => (isNight ? NIGHT : DAY);

const DARK = "#1d2a2e";
const HAIR = "#2b2320";
const RED = "#c8261c";
const GOLD = "#f2c14b";

/** Bút vẽ các hình cơ bản, dùng chung cho cảnh và nhân vật. */
export class Pen {
  constructor(
    readonly g: CanvasRenderingContext2D,
    readonly font: string,
  ) {}

  box(x: number, y: number, width: number, height: number, radius: number | number[], color: string) {
    this.g.fillStyle = color;
    this.g.beginPath();
    this.g.roundRect(x, y, width, height, radius);
    this.g.fill();
  }

  shape(color: string, ...points: [number, number][]) {
    this.g.fillStyle = color;
    this.g.beginPath();
    for (const [x, y] of points) this.g.lineTo(x, y);
    this.g.closePath();
    this.g.fill();
  }

  dot(x: number, y: number, radius: number, color: string, height = radius) {
    this.g.fillStyle = color;
    this.g.beginPath();
    this.g.ellipse(x, y, radius, height, 0, 0, 7);
    this.g.fill();
  }

  line(color: string, width: number, ...points: [number, number][]) {
    this.g.strokeStyle = color;
    this.g.lineWidth = width;
    this.g.beginPath();
    for (const [x, y] of points) this.g.lineTo(x, y);
    this.g.stroke();
  }

  text(text: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = "center") {
    this.g.font = `700 ${size}px ${this.font}`;
    this.g.textAlign = align;
    this.g.fillStyle = color;
    this.g.fillText(text, x, y);
  }

  placed(x: number, y: number, scale: number, turn: number, draw: () => void) {
    this.g.save();
    this.g.translate(x, y);
    this.g.rotate(turn);
    this.g.scale(scale, scale);
    draw();
    this.g.restore();
  }
}

function person(pen: Pen, coat: string, skin: string, hair: string) {
  pen.box(-11, -32, 22, 32, [9, 9, 3, 3], coat);
  pen.dot(0, -42, 9.5, skin);
  pen.g.fillStyle = hair;
  pen.g.beginPath();
  pen.g.arc(0, -43.5, 10.5, Math.PI, 0);
  pen.g.fill();
}

function mother(pen: Pen) {
  person(pen, "#c8433a", "#f1c9a3", HAIR);
  pen.box(-11, -15, 22, 4, 0, GOLD);
  pen.dot(8, -50, 5, HAIR);
  for (const x of [-3, 4]) pen.dot(x, -41, 1.2, HAIR);
  for (const x of [-17, 10]) pen.box(x, -29, 7, 17, 3, "#c8433a");
}

function hemp(pen: Pen) {
  const { g } = pen;
  for (const [lean, height] of [[-9, 40], [0, 54], [9, 42]]) {
    g.strokeStyle = "#3b7a3f";
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(lean * 0.6, -height * 0.5, lean, -height);
    g.stroke();
    for (let leaf = 1; leaf < 5; leaf++) {
      for (const side of [-1, 1]) {
        g.fillStyle = leaf % 2 ? "#58a35a" : "#79bf65";
        g.beginPath();
        g.ellipse((lean * leaf) / 4.6 + side * 7, (-height * leaf) / 4.6 - 3, 8, 3.1, side * -0.5, 0, 7);
        g.fill();
      }
    }
  }
}

function horse(pen: Pen) {
  const { g } = pen;
  const [coat, mane] = ["#9a5a34", "#4b2a1b"];
  for (const x of [-17, -10, 9, 16]) pen.box(x, -21, 5, 21, 1.5, x === -10 || x === 9 ? "#83492a" : coat);
  pen.dot(0, -27, 22, coat, 11);
  pen.shape(coat, [10, -34], [25, -54], [34, -48], [21, -22]);
  pen.placed(33, -50, 1, 0.5, () => {
    pen.dot(3, 0, 11, coat, 5.5);
    pen.dot(11, 1, 4, "#b87a52", 4);
  });
  pen.shape(mane, [7, -36], [22, -60], [28, -55], [14, -32]);
  pen.shape(coat, [26, -54], [27, -63], [32, -55]);
  pen.dot(33, -52, 1.5, "#fff");
  pen.dot(33.4, -52, 0.9, "#111");
  g.strokeStyle = mane;
  g.lineWidth = 5;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(-20, -31);
  g.quadraticCurveTo(-31, -27, -28, -10);
  g.stroke();
}

function scolder(pen: Pen) {
  person(pen, "#2f5f8f", "#ee9f86", "#d8d4c6");
  pen.line(HAIR, 2, [-6, -46], [-1, -43]);
  pen.line(HAIR, 2, [7, -46], [2, -43]);
  pen.dot(1, -37, 3.6, "#5b1712", 2.8);
  pen.shape("#fffdf7", [10, -40], [24, -54], [24, -44]);
  pen.box(18, -68, 26, 18, 6, "#fffdf7");
  pen.text("!!", 31, -54, 15, RED);
  pen.box(10, -34, 14, 6, 3, "#2f5f8f");
}

function question(pen: Pen) {
  pen.box(-3, -20, 6, 20, 1, "#7a5a42");
  pen.shape("#fffdf7", [-8, -26], [8, -26], [0, -15]);
  pen.box(-20, -62, 40, 38, 9, "#fffdf7");
  pen.text("?", 0, -32, 32, RED);
}

const FIGURES: Record<Tone, (pen: Pen) => void> = { 1: mother, 2: hemp, 3: horse, 4: scolder, 5: question };
export const drawFigure = (pen: Pen, tone: Tone, x: number, y: number, scale = 1, turn = 0) =>
  pen.placed(x, y, scale, turn, () => FIGURES[tone](pen));

function wheel(pen: Pen, x: number, y: number, radius: number, travelled: number) {
  pen.dot(x, y, radius, DARK);
  pen.dot(x, y, radius * 0.62, "#d8d2bf");
  pen.dot(x, y, radius * 0.25, DARK);
  for (let spoke = 0; spoke < 3; spoke++) {
    const angle = travelled / radius + (spoke * Math.PI) / 3;
    const [dx, dy] = [Math.cos(angle) * radius * 0.6, Math.sin(angle) * radius * 0.6];
    pen.line(DARK, 1.6, [x - dx, y - dy], [x + dx, y + dy]);
  }
}

export function drawCar(pen: Pen, palette: Palette, tone: Tone | null, isBoarding: boolean, travelled: number) {
  pen.box(-45, -13, 12, 4, 1, DARK);
  pen.box(33, -13, 14, 4, 1, DARK);
  if (tone === null) {
    pen.box(-36, -52, 72, 42, 5, "#0f6a5c");
    pen.box(-39, -56, 78, 8, 4, "#0a4a41");
    pen.box(-36, -24, 72, 5, 0, "#e8c35a");
    for (const x of [-28, -8, 12]) pen.box(x, -44, 15, 15, 2.5, palette.isNight ? "#ffdf8e" : "#dff0ea");
  } else {
    pen.box(-36, -18, 72, 9, 2, "#a5342a");
    pen.box(-36, -20, 72, 4, 1, "#c9563f");
    for (const x of [-36, 32]) pen.box(x, -30, 4, 14, 1, "#7d251d");
    if (!isBoarding) drawFigure(pen, tone, -2, -19, 0.95);
  }
  for (const x of [-22, 22]) wheel(pen, x, -7, 7, travelled);
}

export function drawEngine(pen: Pen, palette: Palette, travelled: number) {
  if (palette.isNight) {
    const beam = pen.g.createLinearGradient(44, 0, 260, 0);
    beam.addColorStop(0, "#ffe9a8aa");
    beam.addColorStop(1, "#ffe9a800");
    pen.g.fillStyle = beam;
    pen.g.beginPath();
    for (const [x, y] of [[46, -34], [260, -90], [260, 30], [46, -26]]) pen.g.lineTo(x, y);
    pen.g.fill();
  }
  pen.box(-44, -14, 90, 6, 2, DARK);
  pen.box(-10, -40, 50, 27, [4, 12, 12, 4], RED);
  pen.box(-10, -36, 48, 5, 2, "#e5675a");
  for (const x of [4, 20]) pen.box(x, -40, 4, 27, 0, GOLD);
  pen.box(-42, -60, 34, 47, 3, "#0f6a5c");
  pen.box(-46, -65, 42, 7, 3, "#0a4a41");
  pen.box(-36, -53, 20, 17, 2.5, palette.isNight ? "#ffdf8e" : "#dff0ea");
  pen.box(12, -58, 11, 20, 1, DARK);
  pen.box(8, -63, 19, 7, 2, "#e8c35a");
  pen.dot(0, -42, 6, "#e8c35a");
  pen.dot(42, -29, 5, "#fff1bd");
  pen.dot(42, -29, 3, "#ffd35c");
  pen.shape(DARK, [40, -14], [56, -2], [36, -2]);
  for (const [x, y, radius] of [[-28, -9, 9.5], [0, -7, 7], [20, -7, 7], [35, -6, 5.5]]) wheel(pen, x, y, radius, travelled);
  const push = Math.sin(travelled / 8) * 3;
  pen.line("#d8d2bf", 3, [-28, -9 + push], [20, -7 + push]);
}
