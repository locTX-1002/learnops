"use client";

import { memo, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { FIRST_DAY_WAGON, LAST_MIDNIGHT, MIDNIGHTS, WAGONS, type Move, type Ride } from "./slow-query-rules";
import type { SlowQueryTexts } from "./slow-query-texts";
import {
  AISLE_X,
  columnX,
  INDEX_LINE,
  lineThrough,
  midnightX,
  nearestMidnight,
  railY,
  SCAN_LINE,
  sliceLine,
  spurTo,
  STRIP,
  STRIP_SCENE_HEIGHT,
  WAGON,
  wagonSpot,
  WIDTH,
  YARD_HEIGHT,
  type Line,
} from "./slow-query-track";
import styles from "./slow-query.module.css";

const clamp = (value: number) => Math.max(0, Math.min(1, value));
/** Phần việc nằm giữa hai mốc của cả lượt chạy. */
const between = (share: number, from: number, to: number) => clamp((share - from) / (to - from));

interface SceneProps {
  ride: Ride;
  /** Lượt chạy đã đi được bao nhiêu, từ 0 đến 1. */
  share: number;
  texts: SlowQueryTexts;
}

function Frame({ height, label, children }: { height: number; label?: string; children: ReactNode }) {
  return (
    <svg className={styles.scene} viewBox={`0 0 ${WIDTH} ${height}`} {...(label ? { role: "img", "aria-label": label } : {})}>
      {children}
    </svg>
  );
}

const Rail = memo(function Rail({ d, tone }: { d: string; tone?: "index" | "idle" }) {
  return (
    <g data-tone={tone} className={styles.rail}>
      <path d={d} className={styles.sleepers} />
      <path d={d} className={styles.steel} />
    </g>
  );
});

/** Vệt tàu đã đi qua: đỏ là đi thừa, xanh là đúng chỗ cần. */
function Trail({ line, share, tone }: { line: Line; share: number; tone: "waste" | "need" }) {
  if (share <= 0) return null;
  return <path d={line.d} pathLength={1} strokeDasharray={`${share} 2`} className={styles.trail} data-tone={tone} />;
}

function Engine({ x, y, angle }: { x: number; y: number; angle: number }) {
  return (
    <g transform={`translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${angle.toFixed(1)})`} className={styles.engine}>
      <path d="M-14 -6.5H8Q15 -6.5 15 0T8 6.5H-14Z" />
      <rect x="-11" y="-4" width="8" height="8" rx="1.5" data-part="cab" />
      <path d="M0 -4V4M4 -4V4" data-part="grille" />
      <circle cx="11.2" cy="0" r="1.9" data-part="lamp" />
    </g>
  );
}

/** Toa nhìn từ trên xuống. Tàu dừng ở đâu thì nắp toa ở đó trượt ra. */
const Wagon = memo(function Wagon({ x, y, state }: { x: number; y: number; state: "shut" | "empty" | "need" | "copy" | "gone" }) {
  const { width, height } = WAGON;
  return (
    <g transform={`translate(${x} ${y})`} className={styles.wagon} data-state={state}>
      <rect width={width} height={height} rx="2.5" data-part="body" />
      {state !== "gone" && (
        <>
          <rect x="3" y="3" width={width - 6} height={height - 6} rx="1" data-part="hold" />
          {(state === "need" || state === "copy") && <path d={`M5 5h6v${height - 10}h-6zM13 5h6v${height - 10}h-6z`} data-part="cargo" />}
          <g data-part="lid">
            <rect x="3" y="3" width={width - 6} height={height - 6} rx="1" />
            <path d={`M8 3V${height - 3}M12 3V${height - 3}M16 3V${height - 3}`} />
          </g>
        </>
      )}
    </g>
  );
});

/** Bảng dữ liệu là một bãi 50 toa. Dùng cho truy vấn 1 và 4. */
export function YardScene({
  ride,
  share,
  texts,
  index,
  wanted,
  children,
}: SceneProps & {
  /** null là chưa có index. isUsed: câu lệnh có đi được theo index này không. */
  index: { isUsed: boolean } | null;
  /** Các toa có dòng cần tìm. */
  wanted: readonly number[];
  children?: ReactNode;
}) {
  const plan = useMemo(() => {
    const opensAt = new Map<number, number>();
    if (ride.kind === "jump") {
      const spurs = ride.wagons.map((wagon) => ({ wagon, line: spurTo(wagon), from: INDEX_LINE.shareNear([AISLE_X, railY(wagonSpot(wagon).row)]) * 0.82 }));
      for (const { wagon, from } of spurs) opensAt.set(wagon, from + 0.14);
      return { line: INDEX_LINE, spurs, opensAt, drive: 0.82 };
    }
    if (ride.kind === "slice") {
      const line = sliceLine(ride.from, ride.to);
      for (let day = ride.from; day < ride.to; day++) {
        const spot = wagonSpot(FIRST_DAY_WAGON + day);
        opensAt.set(FIRST_DAY_WAGON + day, line.shareNear([spot.center, railY(spot.row)]));
      }
      return { line, spurs: [], opensAt, drive: 1 };
    }
    for (let wagon = 0; wagon < WAGONS; wagon++) {
      const spot = wagonSpot(wagon);
      opensAt.set(wagon, SCAN_LINE.shareNear([spot.center, railY(spot.row)]));
    }
    return { line: SCAN_LINE, spurs: [], opensAt, drive: 1 };
  }, [ride]);

  const engine = plan.line.at(share / plan.drive);

  return (
    <Frame height={children ? STRIP_SCENE_HEIGHT : YARD_HEIGHT + 6} label={children ? undefined : texts.scene}>
      <g aria-hidden={children ? true : undefined}>
        <Rail d={SCAN_LINE.d} />
        {index ? (
          <Rail d={`M${AISLE_X} ${railY(0)}V${railY(4)}`} tone={index.isUsed ? "index" : "idle"} />
        ) : (
          <path d={`M${AISLE_X} ${railY(0) + 9}V${railY(4) - 5}`} className={styles.gap} />
        )}
        <Trail line={plan.line} share={share / plan.drive > 1 ? 1 : share / plan.drive} tone={ride.kind === "scan" ? "waste" : "need"} />
        {plan.spurs.map(({ wagon, line, from }) => (
          <Trail key={wagon} line={line} share={between(share, from, from + 0.14)} tone="need" />
        ))}
        {Array.from({ length: WAGONS }, (_, wagon) => {
          const { x, y } = wagonSpot(wagon);
          const isOpen = share > 0 && share >= (plan.opensAt.get(wagon) ?? 2);
          return <Wagon key={wagon} x={x} y={y} state={!isOpen ? "shut" : wanted.includes(wagon) ? "need" : "empty"} />;
        })}
        <Engine {...engine} />
      </g>
      {children}
    </Frame>
  );
}

/** Dải ngày trong index và hai cọc đánh dấu khoảng thời gian. */
export function DayStrip({
  move,
  isLocked,
  texts,
  onMove,
}: {
  move: Move;
  isLocked: boolean;
  texts: SlowQueryTexts;
  onMove: (from: number, to: number) => void;
}) {
  const range = move && "from" in move ? move : { from: 0, to: LAST_MIDNIGHT };
  const [held, setHeld] = useState<"from" | "to">("from");
  const dragging = useRef(false);
  const { top, height, left, right } = STRIP;

  const put = (post: "from" | "to", midnight: number) => {
    const next = { ...range, [post]: Math.max(0, Math.min(LAST_MIDNIGHT, midnight)) };
    if (isLocked || (next.from === range.from && next.to === range.to)) return;
    onMove(next.from, next.to);
  };
  const midnightUnder = (event: MouseEvent<SVGElement>) => {
    const svg = event.currentTarget.ownerSVGElement!;
    return nearestMidnight(new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM()!.inverse()).x);
  };
  const onKeyDown = (post: "from" | "to") => (event: KeyboardEvent) => {
    const now = range[post];
    const next = { ArrowRight: now + 1, ArrowUp: now + 1, ArrowLeft: now - 1, ArrowDown: now - 1, Home: 0, End: LAST_MIDNIGHT }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    put(post, next);
  };
  const [firstWagon, lastWagon] = [columnX(5), columnX(9) + WAGON.width];

  return (
    <g data-locked={isLocked || undefined}>
      <path d={`M${firstWagon} ${YARD_HEIGHT - 6}H${lastWagon}L${right} ${top}H${left}Z`} className={styles.zoom} />
      <g onClick={(event) => put(held, midnightUnder(event))} className={styles.strip} data-strip="days">
        <rect x={left - 12} y={top - 5} width={right - left + 24} height={height + 10} fill="transparent" />
        {MIDNIGHTS.slice(0, -1).map((day, index) => (
          <g key={day} data-in={(move !== null && index >= range.from && index < range.to) || undefined} className={styles.day}>
            <rect x={midnightX(index) + 1} y={top} width={midnightX(1) - midnightX(0) - 2} height={height} rx="2" />
            <text x={(midnightX(index) + midnightX(index + 1)) / 2} y={top + height / 2 + 4.5}>
              {shortDay(day)}
            </text>
          </g>
        ))}
      </g>
      {(["from", "to"] as const).map((post) => {
        const x = midnightX(range[post]);
        // Cọc đầu có tay cầm ở trên, cọc cuối ở dưới, nên hai cọc trùng mốc vẫn cầm được riêng từng cọc.
        const grip = post === "from" ? top - 24 : top + height + 24;
        return (
          <g
            key={post}
            role="slider"
            tabIndex={0}
            aria-label={texts[post === "from" ? "start" : "end"]}
            aria-valuemin={0}
            aria-valuemax={LAST_MIDNIGHT}
            aria-valuenow={range[post]}
            aria-valuetext={shortDay(MIDNIGHTS[range[post]]!)}
            aria-disabled={isLocked || undefined}
            className={styles.post}
            data-post={post}
            data-held={held === post || undefined}
            transform={`translate(${x} 0)`}
            onFocus={() => setHeld(post)}
            onPointerDown={(event) => {
              setHeld(post);
              dragging.current = true;
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => dragging.current && put(post, midnightUnder(event))}
            onPointerUp={() => (dragging.current = false)}
            onPointerCancel={() => (dragging.current = false)}
            onKeyDown={onKeyDown(post)}
          >
            <rect x="-25" y={grip - 25} width="50" height="50" fill="transparent" />
            <path d={post === "from" ? `M0 ${grip}V${top + height + 4}` : `M0 ${grip}V${top - 4}`} data-part="pole" />
            <rect x="-15" y={grip - 12} width="30" height="24" rx="5" data-part="grip" />
            <path d={post === "from" ? `M-4 ${grip - 5}l6 5l-6 5M4 ${grip - 6}v12` : `M4 ${grip - 5}l-6 5l6 5M-4 ${grip - 6}v12`} data-part="mark" />
          </g>
        );
      })}
    </g>
  );
}

const shortDay = (day: string) => `${Number(day.slice(8))}/${Number(day.slice(5, 7))}`;

const TRIPS = 101;
const [APP_X, DB_X] = [66, WIDTH - 66];
const tripY = (trip: number) => 34 + trip * 1.86;
const ROUND = lineThrough([[APP_X + 16, 124], [DB_X - 16, 124]]);

/** Hai ga và các chuyến đi về giữa chúng. Dùng cho truy vấn 2. */
export function TripScene({ ride, share, texts }: SceneProps) {
  const load = ride.kind === "trips" ? ride.load : "one-by-one";
  // Vài chuyến đầu chạy chậm cho kịp nhìn, sau đó các vạch dồn lên nhanh dần.
  const trips = load === "one-by-one" ? 1 + (TRIPS - 1) * share ** 2.2 : 0;
  const made = share >= 1 ? TRIPS : Math.floor(trips);
  const legs = load === "one-by-one" ? 12 : load === "everything" ? 4 : 2;
  const phase = (share * legs) % 2;
  const isBack = share >= 1 || phase > 1;
  const reach = share >= 1 ? 0 : phase <= 1 ? phase : 2 - phase;
  const y = load === "one-by-one" ? tripY(Math.min(TRIPS - 1, made)) : load === "joined" ? 130 : 62;
  const engine = ROUND.at(reach);
  const arrived = between(share, 0.75, 1);

  return (
    <Frame height={YARD_HEIGHT + 24} label={texts.scene}>
      {load !== "one-by-one" && <Rail d={`M${APP_X} ${y}H${DB_X}`} />}
      {load === "one-by-one" &&
        Array.from({ length: made }, (_, trip) => (
          <path key={trip} d={`M${APP_X} ${tripY(trip)}H${DB_X}`} className={styles.trip} data-tone={trip === 0 ? "need" : "waste"} />
        ))}
      {load === "one-by-one" && share === 0 && <Rail d={`M${APP_X} ${tripY(0)}H${DB_X}`} />}
      {load === "joined" &&
        isBack &&
        Array.from({ length: 6 }, (_, wagon) => {
          // Đoàn toa ra khỏi ga PostgreSQL ngay sau đầu tàu; nhà ga vẽ sau nên che phần chưa ra.
          const x = engine.x + 17 + wagon * 27;
          return x < DB_X + 30 && <Wagon key={wagon} x={x} y={y - WAGON.height / 2} state="need" />;
        })}
      {load === "everything" &&
        share > 0 &&
        Array.from({ length: 48 }, (_, wagon) => {
          const { x, y: top } = cargoSpot(wagon);
          return <Wagon key={wagon} x={x} y={top} state={arrived * 48 <= wagon ? "gone" : wagon === 0 ? "need" : "empty"} />;
        })}
      <Station x={4} label={texts.app} icon="app" />
      <Station x={WIDTH - 62} label="PostgreSQL" icon="db" />
      <Engine x={engine.x} y={y} angle={isBack ? 180 : 0} />
    </Frame>
  );
}
/** Hàng chở về khi lấy hết: 48 toa xếp thành tám cột. */
const cargoSpot = (wagon: number) => ({ x: WIDTH / 2 - 106.5 + (wagon % 8) * 27, y: 84 + Math.floor(wagon / 8) * 21 });

function Station({ x, label, icon }: { x: number; label: string; icon: "app" | "db" }) {
  return (
    <g transform={`translate(${x} 0)`} className={styles.station}>
      <rect y="28" width="58" height={YARD_HEIGHT - 12} rx="4" />
      <text x={icon === "app" ? 29 : 56} y="17" data-end={icon === "db" || undefined}>
        {label}
      </text>
      {icon === "app" ? (
        <path d="M17 112h24v18h-24zM13 135h32" />
      ) : (
        <path d="M17 113c0-6 24-6 24 0v18c0 6-24 6-24 0zM17 113c0 6 24 6 24 0M17 122c0 6 24 6 24 0" />
      )}
    </g>
  );
}

const CARD_WAGONS = 20;
const COPY_RAIL = 88;
const OUT = lineThrough([[15, COPY_RAIL], [WIDTH - 20, COPY_RAIL]]);

/** Thẻ tải về ở trên, bản sao để dò thay đổi ở dưới. Dùng cho truy vấn 3. */
export function CopyScene({ ride, share, texts }: SceneProps) {
  const isStuck = ride.kind === "stuck";
  const { copies, compares } = ride.kind === "copies" ? ride : { copies: true, compares: false };
  const load = isStuck ? 0 : compares ? clamp(share * 2) : share;
  const check = compares ? between(share, 0.5, 1) : 0;
  const engine = OUT.at(check > 0 ? 1 - check : load);

  return (
    <Frame height={184} label={texts.scene}>
      <text x="23" y="15" className={styles.label}>
        {texts.results}
      </text>
      <text x="23" y="112" className={styles.label} data-tone={copies ? undefined : "need"}>
        {copies ? texts.copies : texts.copiesGone}
      </text>
      <Rail d={OUT.d} />
      <Trail line={OUT} share={load} tone={copies ? "waste" : "need"} />
      {Array.from({ length: CARD_WAGONS }, (_, wagon) => {
        const x = columnX(wagon % 10);
        const row = Math.floor(wagon / 10);
        const isLoaded = load > 0 && load >= OUT.shareNear([x + WAGON.width / 2, COPY_RAIL]);
        const isChecked = check > 0 && 1 - check <= OUT.shareNear([x + WAGON.width / 2, COPY_RAIL]);
        return (
          <g key={wagon}>
            <Wagon x={x} y={24 + row * 24} state={isLoaded ? "need" : "gone"} />
            <Wagon x={x} y={122 + row * 24} state={copies && isLoaded ? "copy" : "gone"} />
            {isChecked && <path d={`M${x + 12} ${45 + row * 24}V${118 + row * 24}`} className={styles.compare} />}
          </g>
        );
      })}
      <Engine x={engine.x} y={engine.y} angle={check > 0 ? 180 : 0} />
      {isStuck && (
        <g className={styles.stop} transform={`translate(44 ${COPY_RAIL})`}>
          <path d="M0 -11V11" />
          <circle r="6" />
          <path d="M-2.6 -2.6l5.2 5.2M2.6 -2.6l-5.2 5.2" />
        </g>
      )}
    </Frame>
  );
}
