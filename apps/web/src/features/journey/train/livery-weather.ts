import type { LiverySpec } from "./types";

interface WeatherArgs {
  cCtx: CanvasRenderingContext2D;
  sCtx: CanvasRenderingContext2D;
  bCtx: CanvasRenderingContext2D;
  spec: LiverySpec;
  W: number;
  H: number;
  span: number;
  minY: number;
  scaleX: number;
  scaleY: number;
  ySign: number;
  pxY: (y: number) => number;
  sToCanvas: (s: number) => number;
}

/** Vẽ lưới tản nhiệt hông kèm quầng muội dầu và vệt bẩn chảy xuống. */
export function drawGrillesAndWeathering(a: WeatherArgs): void {
  const { cCtx, sCtx, bCtx, spec, W, minY, scaleX, scaleY, ySign, pxY, sToCanvas } = a;
  for (const gr of spec.grilles ?? []) {
    const [x0, x1] = [sToCanvas(gr.s0), sToCanvas(gr.s1)];
    const [y0, gh] = [Math.min(pxY(gr.y0), pxY(gr.y1)), Math.abs(pxY(gr.y1) - pxY(gr.y0))];
    if (spec.weathering > 0.4) {
      const pad = Math.max(8, gh * 0.26);
      const halo = cCtx.createRadialGradient((x0 + x1) * 0.5, y0 + gh * 0.5, Math.min(x1 - x0, gh) * 0.25, (x0 + x1) * 0.5, y0 + gh * 0.5, (x1 - x0) * 0.65 + pad);
      halo.addColorStop(0, "rgba(18,16,14,0.68)");
      halo.addColorStop(0.6, "rgba(24,20,16,0.34)");
      halo.addColorStop(1, "rgba(24,20,16,0)");
      cCtx.fillStyle = halo;
      cCtx.fillRect(x0 - pad, y0 - pad, x1 - x0 + pad * 2, gh + pad * 2.2);
      sCtx.fillStyle = "rgb(0,236,40)";
      sCtx.fillRect(x0 - pad * 0.4, y0 - pad * 0.3, x1 - x0 + pad * 0.8, gh + pad * 0.8);
      const dripBot = ySign < 0 ? y0 + gh : y0;
      const dripH = Math.max(10, gh * 0.85);
      for (let d = 0; d < 8; d++) {
        const dx = x0 + ((d + 0.5) / 8) * (x1 - x0);
        const dg = cCtx.createLinearGradient(0, dripBot, 0, dripBot - ySign * dripH);
        dg.addColorStop(0, "rgba(22,18,14,0.52)");
        dg.addColorStop(1, "rgba(22,18,14,0)");
        cCtx.fillStyle = dg;
        cCtx.fillRect(dx - 2, Math.min(dripBot, dripBot - ySign * dripH), 4 + (d % 3), dripH * (0.55 + (d % 3) * 0.2));
      }
    }
    cCtx.fillStyle = "#172021";
    cCtx.fillRect(x0, y0, x1 - x0, gh);
    bCtx.fillStyle = "rgb(45,45,45)";
    bCtx.fillRect(x0, y0, x1 - x0, gh);
    sCtx.fillStyle = "rgb(0,195,90)";
    sCtx.fillRect(x0, y0, x1 - x0, gh);
    cCtx.fillStyle = "#2b3838";
    for (let i = 0; i < 10; i++) cCtx.fillRect(x0 + 2, y0 + (i / 10) * gh, x1 - x0 - 4, Math.max(1, gh / 22));
  }

  if (spec.weathering <= 0) return;
  const dustH = scaleY * (spec.kind === 4 ? 0.6 : 1.25);
  const grad = cCtx.createLinearGradient(0, pxY(minY), 0, pxY(minY) + ySign * dustH);
  const alpha = spec.weathering * (spec.kind === 4 ? 0.22 : 0.6);
  grad.addColorStop(0, `rgba(88,62,40,${alpha})`);
  grad.addColorStop(0.5, `rgba(104,76,52,${alpha * 0.48})`);
  grad.addColorStop(1, "rgba(104,76,52,0)");
  cCtx.fillStyle = grad;
  cCtx.fillRect(0, Math.min(pxY(minY), pxY(minY) + ySign * dustH), W, dustH);

  if (spec.kind !== 4) {
    const patches = Math.max(10, Math.round(spec.length * 1.4));
    for (let p = 0; p < patches; p++) {
      const s1 = Math.sin(p * 91.7 + spec.kind * 37.3) * 43758.5453;
      const r0 = s1 - Math.floor(s1);
      const s2 = Math.sin(p * 173.1 + 19.3) * 43758.5453;
      const r1 = s2 - Math.floor(s2);
      const px = r0 * W;
      const py = pxY(minY + r1 * 0.85);
      const pr = Math.max(12, scaleX * (0.55 + r1 * 0.8));
      const mg = cCtx.createRadialGradient(px, py, 2, px, py, pr);
      mg.addColorStop(0, `rgba(62,44,28,${spec.weathering * 0.34})`);
      mg.addColorStop(1, "rgba(62,44,28,0)");
      cCtx.fillStyle = mg;
      cCtx.fillRect(px - pr, py - pr, pr * 2, pr * 2);
    }
  }

  const sGrad = sCtx.createLinearGradient(0, pxY(minY), 0, pxY(minY) + ySign * dustH);
  sGrad.addColorStop(0, `rgba(0,232,10,${Math.min(1, spec.weathering * 0.92)})`);
  sGrad.addColorStop(1, "rgba(0,232,10,0)");
  sCtx.fillStyle = sGrad;
  sCtx.fillRect(0, Math.min(pxY(minY), pxY(minY) + ySign * dustH), W, dustH);

  for (const bs of spec.bogieS) {
    const bx = sToCanvas(bs);
    const rad = Math.max(20, scaleX * 2.2);
    const bg = cCtx.createRadialGradient(bx, pxY(minY + 0.18), 2, bx, pxY(minY + 0.18), rad);
    bg.addColorStop(0, `rgba(58,40,26,${spec.weathering * 0.5})`);
    bg.addColorStop(1, "rgba(58,40,26,0)");
    cCtx.fillStyle = bg;
    cCtx.fillRect(bx - rad, pxY(minY) - rad, rad * 2, rad * 2);
  }
}

/** Vẽ vệt muội khói quanh ống xả/quạt tản nhiệt trên nóc loang nhẹ sang mép hông trên. */
export function drawExhaustSoot(
  cCtx: CanvasRenderingContext2D,
  sCtx: CanvasRenderingContext2D,
  spec: LiverySpec,
  W: number,
  H: number,
  span: number,
  roofVRight: number,
  roofVLeft: number,
  sToCanvas: (s: number) => number,
): void {
  for (const es of spec.exhaustS ?? []) {
    const ex = sToCanvas(es + 0.55);
    const ey = (1 - (roofVLeft + roofVRight) * 0.5) * H;
    const rx = Math.max(24, (W / span) * 1.65);
    const ry = Math.max(18, (roofVLeft - roofVRight) * H * 0.85);
    cCtx.save();
    cCtx.translate(ex, ey);
    cCtx.scale(rx, ry);
    const soot = cCtx.createRadialGradient(0, 0, 0.1, 0, 0, 1);
    soot.addColorStop(0, "rgba(14,16,17,0.62)");
    soot.addColorStop(0.55, "rgba(20,20,18,0.26)");
    soot.addColorStop(1, "rgba(20,20,18,0)");
    cCtx.fillStyle = soot;
    cCtx.fillRect(-1, -1, 2, 2);
    cCtx.restore();
    sCtx.fillStyle = "rgba(0,242,10,0.65)";
    sCtx.beginPath();
    sCtx.ellipse(ex, ey, rx * 0.65, ry * 0.65, 0, 0, Math.PI * 2);
    sCtx.fill();
  }
}
