"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  findNearestPort,
  getStageLayout,
  isPointInDropZone,
  leverActionAtX,
  railPath,
  type LeverGeom,
  type PortDef,
  type StationBox,
} from "./erd-stations-layout";
import type { DeleteAction, ErdGameState, PortId } from "./erd-stations-rules";
import type { ErdTexts } from "./erd-stations-texts";
import styles from "./play.module.css";

interface DragPortState {
  kind: "port";
  from: PortId;
  x: number;
  y: number;
  hoverPort: PortId | null;
}

interface DragJunctionState {
  kind: "junction";
  offsetX: number;
  offsetY: number;
  x: number;
  y: number;
  overZone: boolean;
}

interface DragLeverState {
  kind: "lever";
  x: number;
  previewAction: DeleteAction;
}

type DragState = DragPortState | DragJunctionState | DragLeverState | null;

interface ErdStationsSceneProps {
  state: ErdGameState;
  compact: boolean;
  reducedMotion: boolean;
  texts: ErdTexts;
  selectedKeyboardPort: PortId | null;
  onConnectPorts: (from: PortId, to: PortId) => void;
  onPlaceJunction: () => void;
  onSelectDeleteAction: (action: DeleteAction) => void;
}

function toSvgPoint(svg: SVGSVGElement, clientX: number, clientY: number): { x: number; y: number } {
  const ctm = svg.getScreenCTM();
  if (ctm) {
    const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return { x: pt.x, y: pt.y };
  }
  const rect = svg.getBoundingClientRect();
  const vb = svg.viewBox.baseVal;
  return {
    x: ((clientX - rect.left) / Math.max(1, rect.width)) * vb.width,
    y: ((clientY - rect.top) / Math.max(1, rect.height)) * vb.height,
  };
}

function tryCapture(element: Element, pointerId: number) {
  try {
    element.setPointerCapture(pointerId);
  } catch {
    // Ignore when synthetic pointer events do not own an active pointer.
  }
}

function sampleCubic(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  t: number,
): { x: number; y: number } {
  const dx = Math.abs(x2 - x1);
  const handle = Math.max(46, Math.min(130, dx * 0.5));
  const c1x = x1 + (x2 >= x1 ? handle : -handle);
  const c2x = x2 + (x2 >= x1 ? -handle : handle);
  const u = 1 - t;
  return {
    x: u * u * u * x1 + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x2,
    y: u * u * u * y1 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y2,
  };
}

function useAnimatedProgress(activeKey: string, reducedMotion: boolean): number {
  const [progressState, setProgressState] = useState<{ key: string; value: number }>({
    key: activeKey,
    value: reducedMotion ? 1 : 0,
  });

  useEffect(() => {
    if (reducedMotion || !activeKey) return;
    let rafId = 0;
    const start = performance.now();
    const duration = 420;
    const tick = (now: number) => {
      const value = Math.min(1, (now - start) / duration);
      setProgressState({ key: activeKey, value });
      if (value < 1) rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [activeKey, reducedMotion]);

  if (reducedMotion || !activeKey) return 1;
  return progressState.key === activeKey ? progressState.value : 0;
}

export function ErdStationsScene({
  state,
  compact,
  reducedMotion,
  texts,
  selectedKeyboardPort,
  onConnectPorts,
  onPlaceJunction,
  onSelectDeleteAction,
}: ErdStationsSceneProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<DragState>(null);
  const layout = getStageLayout(state.stage, compact);
  const portMap = new Map<PortId, PortDef>(layout.ports.map((p) => [p.id, p]));
  const stationMap = new Map<string, StationBox>(layout.stations.map((s) => [s.id, s]));

  const animKey =
    state.stage === 0 && state.stageSolved
      ? "s0-solved"
      : state.stage === 1 && state.junctionPlaced
        ? "s1-placed"
        : state.stage === 3 && state.stageSolved
          ? "s3-solved"
          : "";
  const carProgress = useAnimatedProgress(animKey, reducedMotion);

  const visibleStations =
    state.stage === 1 && !state.junctionPlaced
      ? layout.stations.filter((s) => s.id !== "order_items")
      : layout.stations;

  const snapRadius = compact ? 38 : 34;

  function handlePortDown(port: PortDef, event: ReactPointerEvent<SVGGElement>) {
    const svg = event.currentTarget.ownerSVGElement;
    if (!port.interactive || state.stageSolved || !svg) return;
    event.preventDefault();
    event.stopPropagation();
    const p = toSvgPoint(svg, event.clientX, event.clientY);
    tryCapture(svg, event.pointerId);
    setDrag({ kind: "port", from: port.id, x: p.x, y: p.y, hoverPort: null });
  }

  function handleJunctionDown(event: ReactPointerEvent<SVGGElement>) {
    const svg = event.currentTarget.ownerSVGElement;
    if (state.stage !== 1 || state.junctionPlaced || !layout.junctionDock || !svg) return;
    event.preventDefault();
    event.stopPropagation();
    const p = toSvgPoint(svg, event.clientX, event.clientY);
    tryCapture(svg, event.pointerId);
    setDrag({
      kind: "junction",
      offsetX: p.x - layout.junctionDock.x,
      offsetY: p.y - layout.junctionDock.y,
      x: layout.junctionDock.x,
      y: layout.junctionDock.y,
      overZone: false,
    });
  }

  function handleLeverDown(lever: LeverGeom, event: ReactPointerEvent<SVGGElement>) {
    const svg = event.currentTarget.ownerSVGElement;
    if (state.stage !== 2 || !svg) return;
    event.preventDefault();
    event.stopPropagation();
    const p = toSvgPoint(svg, event.clientX, event.clientY);
    const minX = lever.stops[0]!.x;
    const maxX = lever.stops[lever.stops.length - 1]!.x;
    const clampedX = Math.max(minX, Math.min(maxX, p.x));
    const action = leverActionAtX(lever, clampedX);
    tryCapture(svg, event.pointerId);
    setDrag({ kind: "lever", x: clampedX, previewAction: action });
  }

  function handlePointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (!drag || !svgRef.current) return;
    const p = toSvgPoint(svgRef.current, event.clientX, event.clientY);
    if (drag.kind === "port") {
      const hover = findNearestPort(layout.ports, p.x, p.y, snapRadius, drag.from);
      if (hover?.id !== drag.hoverPort || Math.hypot(p.x - drag.x, p.y - drag.y) > 0.5) {
        setDrag({ ...drag, x: p.x, y: p.y, hoverPort: hover?.id ?? null });
      }
      return;
    }
    if (drag.kind === "junction" && layout.dropZone && layout.junctionDock) {
      const nextX = p.x - drag.offsetX;
      const nextY = p.y - drag.offsetY;
      const centerX = nextX + layout.junctionDock.w / 2;
      const centerY = nextY + layout.junctionDock.h / 2;
      const overZone = isPointInDropZone(layout.dropZone, centerX, centerY, compact ? 28 : 24);
      setDrag({ ...drag, x: nextX, y: nextY, overZone });
      return;
    }
    if (drag.kind === "lever" && layout.lever) {
      const minX = layout.lever.stops[0]!.x;
      const maxX = layout.lever.stops[layout.lever.stops.length - 1]!.x;
      const clampedX = Math.max(minX, Math.min(maxX, p.x));
      setDrag({ ...drag, x: clampedX, previewAction: leverActionAtX(layout.lever, clampedX) });
    }
  }

  function finishDrag(event: ReactPointerEvent<SVGSVGElement>) {
    if (!drag || !svgRef.current) return;
    const p = toSvgPoint(svgRef.current, event.clientX, event.clientY);
    if (drag.kind === "port") {
      const target = findNearestPort(layout.ports, p.x, p.y, snapRadius, drag.from);
      setDrag(null);
      if (target) onConnectPorts(drag.from, target.id);
      return;
    }
    if (drag.kind === "junction" && layout.dropZone && layout.junctionDock) {
      const nextX = p.x - drag.offsetX;
      const nextY = p.y - drag.offsetY;
      const centerX = nextX + layout.junctionDock.w / 2;
      const centerY = nextY + layout.junctionDock.h / 2;
      const hit = isPointInDropZone(layout.dropZone, centerX, centerY, compact ? 28 : 24);
      setDrag(null);
      if (hit) onPlaceJunction();
      return;
    }
    if (drag.kind === "lever" && layout.lever) {
      const action = leverActionAtX(layout.lever, p.x);
      setDrag(null);
      onSelectDeleteAction(action);
    }
  }

  const cancelDrag = () => setDrag(null);

  const fontMono = '"JetBrains Mono", monospace';
  const fontBody = '"Be Vietnam Pro", system-ui, sans-serif';

  const padX = compact ? 13 : 16;

  function renderRail(fromId: PortId, toId: PortId, key: string, colorVar: string, labelFrom: string, labelTo: string) {
    const p1 = portMap.get(fromId);
    const p2 = portMap.get(toId);
    if (!p1 || !p2) return null;
    const d = railPath(p1.x, p1.y, p2.x, p2.y);
    const startBadge = sampleCubic(p1.x, p1.y, p2.x, p2.y, 0.14);
    const endBadge = sampleCubic(p1.x, p1.y, p2.x, p2.y, 0.86);
    return (
      <g key={key} data-rail={`${fromId}->${toId}`}>
        <path d={d} fill="none" stroke="var(--line)" strokeWidth={11} strokeDasharray="4 9" strokeLinecap="butt" opacity={0.8} />
        <path d={d} fill="none" stroke={colorVar} strokeWidth={4} strokeLinecap="round" />
        <circle cx={startBadge.x} cy={startBadge.y} r={9.5} fill="var(--surface)" stroke={colorVar} strokeWidth={2} />
        <text x={startBadge.x} y={startBadge.y + 3.5} textAnchor="middle" fontSize={10} fontWeight={700} fill={colorVar} fontFamily={fontBody}>
          {labelFrom}
        </text>
        <circle cx={endBadge.x} cy={endBadge.y} r={9.5} fill="var(--surface)" stroke={colorVar} strokeWidth={2} />
        <text x={endBadge.x} y={endBadge.y + 3.5} textAnchor="middle" fontSize={10} fontWeight={700} fill={colorVar} fontFamily={fontBody}>
          {labelTo}
        </text>
      </g>
    );
  }

  function renderCargoCar(x: number, y: number, label: string, colorVar: string, textColorVar: string, angle = 0, opacity = 1, struck = false) {
    const w = compact ? 74 : 84;
    const h = compact ? 24 : 26;
    return (
      <g transform={`translate(${x.toFixed(1)}, ${y.toFixed(1)}) rotate(${angle})`} opacity={opacity}>
        <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={5} fill={colorVar} stroke="var(--ink)" strokeWidth={1.5} />
        <circle cx={-w * 0.28} cy={h / 2 + 1} r={3.6} fill="var(--ink)" />
        <circle cx={w * 0.28} cy={h / 2 + 1} r={3.6} fill="var(--ink)" />
        <text x={0} y={4} textAnchor="middle" fontSize={compact ? 10.5 : 11.5} fontWeight={700} fill={textColorVar} fontFamily={fontBody}>
          {label}
        </text>
        {struck && (
          <>
            <line x1={-w / 2 + 6} y1={-h / 2 + 4} x2={w / 2 - 6} y2={h / 2 - 4} stroke="var(--on-accent)" strokeWidth={2.5} strokeLinecap="round" />
            <line x1={w / 2 - 6} y1={-h / 2 + 4} x2={-w / 2 + 6} y2={h / 2 - 4} stroke="var(--on-accent)" strokeWidth={2.5} strokeLinecap="round" />
          </>
        )}
      </g>
    );
  }

  function renderStationCard(
    station: StationBox,
    options: {
      isDock?: boolean;
      ghost?: boolean;
      showReverseFlash?: boolean;
      deleted?: boolean;
      showPorts?: boolean;
    } = {},
  ) {
    const { isDock = false, ghost = false, showReverseFlash = false, deleted = false, showPorts = true } = options;
    const titleSize = compact ? 12.5 : 14.5;
    const colSize = compact ? 9.5 : 12;
    const stroke = showReverseFlash
      ? "var(--bad)"
      : deleted
        ? "var(--bad)"
        : isDock
          ? "var(--accent)"
          : "var(--ink-soft)";

    return (
      <g
        key={isDock ? "dock-order_items" : station.id}
        data-station={isDock ? undefined : station.id}
        data-draggable={isDock ? "order-items" : undefined}
        className={isDock ? styles.erdDraggable : undefined}
        opacity={deleted ? 0.52 : ghost ? 0.96 : 1}
        onPointerDown={isDock ? handleJunctionDown : undefined}
      >
        <rect
          x={station.x}
          y={station.y}
          width={station.w}
          height={station.h}
          rx={10}
          fill="var(--surface)"
          stroke={stroke}
          strokeWidth={isDock || showReverseFlash ? 2.5 : 1.75}
          strokeDasharray={isDock ? "6 3" : undefined}
        />
        <rect
          x={station.x}
          y={station.y}
          width={station.w}
          height={station.headerHeight}
          rx={9}
          fill={isDock ? "var(--action)" : "var(--accent)"}
        />
        <rect
          x={station.x}
          y={station.y + station.headerHeight - 9}
          width={station.w}
          height={9}
          fill={isDock ? "var(--action)" : "var(--accent)"}
        />
        <text
          x={station.x + 10}
          y={station.y + station.headerHeight * 0.67}
          fontSize={titleSize}
          fontWeight={700}
          fill={isDock ? "var(--on-action)" : "var(--on-accent)"}
          fontFamily={fontMono}
        >
          {station.title}
        </text>
        {isDock && (
          <text
            x={station.x + station.w - 8}
            y={station.y + station.headerHeight * 0.67}
            textAnchor="end"
            fontSize={compact ? 9.5 : 10.5}
            fontWeight={700}
            fill="var(--on-action)"
            fontFamily={fontBody}
          >
            {texts.dragHint}
          </text>
        )}
        {station.columns.map((col, idx) => {
          const rowY = station.y + station.headerHeight + idx * station.rowHeight;
          const textY = rowY + station.rowHeight * 0.66 + 1;
          const isKeySelected = col.portId !== undefined && col.portId === selectedKeyboardPort;
          const isHovered = drag?.kind === "port" && col.portId !== undefined && drag.hoverPort === col.portId;
          return (
            <g key={col.name}>
              {(isKeySelected || isHovered) && (
                <rect x={station.x + 2} y={rowY + 2} width={station.w - 4} height={station.rowHeight - 2} rx={4} fill="var(--accent-soft)" />
              )}
              {idx > 0 && (
                <line x1={station.x + 6} y1={rowY} x2={station.x + station.w - 6} y2={rowY} stroke="var(--line)" strokeWidth={1} />
              )}
              <text x={station.x + padX} y={textY} fontSize={colSize} fontWeight={500} fill="var(--ink)" fontFamily={fontMono}>
                {col.name}
              </text>
              {col.tag && (
                <text
                  x={station.x + station.w - padX}
                  y={textY}
                  textAnchor="end"
                  fontSize={compact ? 9 : 10}
                  fontWeight={700}
                  fill={col.tag === "PK" ? "var(--accent)" : "var(--ink-soft)"}
                  fontFamily={fontMono}
                >
                  {col.tag}
                </text>
              )}
            </g>
          );
        })}
        {showReverseFlash && (
          <g>
            <rect
              x={station.x + 6}
              y={station.y + station.h + 5}
              width={station.w - 12}
              height={22}
              rx={5}
              fill="var(--bad)"
            />
            <text
              x={station.x + station.w / 2}
              y={station.y + station.h + 20}
              textAnchor="middle"
              fontSize={compact ? 9.5 : 10.5}
              fontWeight={700}
              fill="var(--surface)"
              fontFamily={fontMono}
            >
              {state.stage === 0 ? "order_id: #7, #8 ?" : "loan_id: #12, #13 ?"}
            </text>
          </g>
        )}
        {deleted && (
          <g>
            <line
              x1={station.x + 10}
              y1={station.y + 10}
              x2={station.x + station.w - 10}
              y2={station.y + station.h - 10}
              stroke="var(--bad)"
              strokeWidth={4}
              strokeLinecap="round"
            />
            <line
              x1={station.x + station.w - 10}
              y1={station.y + 10}
              x2={station.x + 10}
              y2={station.y + station.h - 10}
              stroke="var(--bad)"
              strokeWidth={4}
              strokeLinecap="round"
            />
            <rect x={station.x + station.w / 2 - 42} y={station.y + station.h + 6} width={84} height={20} rx={5} fill="var(--bad)" />
            <text
              x={station.x + station.w / 2}
              y={station.y + station.h + 20}
              textAnchor="middle"
              fontSize={10}
              fontWeight={700}
              fill="var(--surface)"
              fontFamily={fontBody}
            >
              {texts.deletedBadge}
            </text>
          </g>
        )}
        {showPorts &&
          !isDock &&
          layout.ports
            .filter((p) => p.station === station.id && p.interactive)
            .map((port) => {
              const isFrom = (drag?.kind === "port" && drag.from === port.id) || selectedKeyboardPort === port.id;
              const isHover = drag?.kind === "port" && drag.hoverPort === port.id;
              const r = compact ? 9 : 8;
              return (
                <g
                  key={port.id}
                  data-port={port.id}
                  className={styles.erdPort}
                  onPointerDown={(e) => handlePortDown(port, e)}
                >
                  {/* Wide hit target for touch */}
                  <circle cx={port.x} cy={port.y} r={22} fill="transparent" />
                  <circle
                    cx={port.x}
                    cy={port.y}
                    r={isHover || isFrom ? r + 3 : r}
                    fill={isFrom || isHover ? "var(--action)" : "var(--surface)"}
                    stroke={isFrom || isHover ? "var(--ink)" : "var(--accent)"}
                    strokeWidth={2.5}
                  />
                  <circle cx={port.x} cy={port.y} r={3} fill={isFrom || isHover ? "var(--on-action)" : "var(--accent)"} />
                </g>
              );
            })}
      </g>
    );
  }

  function renderStageDetails() {
    // Stage 0: Order #7 car & reverse derail
    if (state.stage === 0) {
      const orders = stationMap.get("orders")!;
      const users = stationMap.get("users")!;
      if (state.stageSolved) {
        const p1 = portMap.get("orders.user_id")!;
        const p2 = portMap.get("users.id")!;
        const pos = sampleCubic(p1.x, p1.y, p2.x, p2.y, 0.15 + 0.7 * carProgress);
        return renderCargoCar(pos.x, pos.y - 18, texts.carOrder7, "var(--good)", "var(--surface)");
      }
      if (state.derailed) {
        const derailX = compact ? users.x + 68 : users.x + users.w - 40;
        const derailY = compact ? users.y + users.h + 90 : users.y + users.h + 88;
        return (
          <g data-derailed="true">
            <path d={railPath(users.x + users.w, users.y + 42, orders.x, orders.y + 42)} fill="none" stroke="var(--bad)" strokeWidth={3.5} strokeDasharray="6 5" />
            {renderCargoCar(derailX - 24, derailY + 26, texts.carOrder7, "var(--bad)", "var(--surface)", 20, 1)}
            {renderCargoCar(derailX + 44, derailY - 4, texts.carOrder8, "var(--action)", "var(--on-action)", -5, 1)}
          </g>
        );
      }
      return renderCargoCar(orders.x + orders.w / 2, orders.y - 22, texts.carOrder7, "var(--action)", "var(--on-action)");
    }

    // Stage 1: drop zone, dock, jam cars, solved flow
    if (state.stage === 1 && layout.dropZone && layout.junctionDock) {
      const zone = layout.dropZone;
      const isOver = drag?.kind === "junction" && drag.overZone;
      const orders = stationMap.get("orders")!;
      const products = stationMap.get("products")!;

      return (
        <>
          {!state.junctionPlaced && (
            <g data-dropzone="order-items">
              <rect
                x={zone.x}
                y={zone.y}
                width={zone.w}
                height={zone.h}
                rx={12}
                fill={isOver ? "var(--accent-soft)" : "var(--ground)"}
                stroke={isOver ? "var(--good)" : "var(--accent)"}
                strokeWidth={isOver ? 3 : 2}
                strokeDasharray="8 6"
              />
              <text
                x={zone.x + zone.w / 2}
                y={zone.y + zone.h / 2 + 4}
                textAnchor="middle"
                fontSize={compact ? 11.5 : 13}
                fontWeight={700}
                fill="var(--ink-soft)"
                fontFamily={fontBody}
              >
                {texts.dropZoneLabel}
              </text>
            </g>
          )}
          {state.jammed && !state.junctionPlaced && (
            <g data-jammed="true">
              <path
                d={railPath(orders.x + orders.w, orders.y + 44, products.x, products.y + 44)}
                fill="none"
                stroke="var(--bad)"
                strokeWidth={4}
                strokeDasharray="7 5"
              />
              {renderCargoCar(zone.x + zone.w * 0.34, zone.y + zone.h * 0.28, texts.carOrder7, "var(--bad)", "var(--surface)", -14)}
              {renderCargoCar(zone.x + zone.w * 0.56, zone.y + zone.h * 0.42, texts.carOrder8, "var(--action)", "var(--on-action)", 16)}
              {renderCargoCar(zone.x + zone.w * 0.48, zone.y + zone.h * 0.68, texts.carOrder7, "var(--bad)", "var(--surface)", -8)}
            </g>
          )}
          {!state.junctionPlaced && drag?.kind !== "junction" && (
            <>
              <text
                x={layout.junctionDock.x + layout.junctionDock.w / 2}
                y={layout.junctionDock.y - 8}
                textAnchor="middle"
                fontSize={compact ? 11 : 12}
                fontWeight={600}
                fill="var(--ink-soft)"
                fontFamily={fontBody}
              >
                {texts.dockLabel}
              </text>
              {renderStationCard(layout.junctionDock, { isDock: true, showPorts: false })}
            </>
          )}
          {state.junctionPlaced && (
            <>
              {(() => {
                const p1 = portMap.get("order_items.order_id")!;
                const p2 = portMap.get("orders.id")!;
                const p3 = portMap.get("order_items.product_id")!;
                const p4 = portMap.get("products.id")!;
                const c1 = sampleCubic(p2.x, p2.y, p1.x, p1.y, 0.25 + 0.5 * carProgress);
                const c2 = sampleCubic(p3.x, p3.y, p4.x, p4.y, 0.25 + 0.5 * carProgress);
                return (
                  <>
                    {renderCargoCar(c1.x, c1.y + (compact ? 38 : 96), texts.carOrder7, "var(--good)", "var(--surface)")}
                    {renderCargoCar(c2.x, c2.y + (compact ? 38 : 96), texts.carOrder8, "var(--good)", "var(--surface)")}
                  </>
                );
              })()}
            </>
          )}
        </>
      );
    }

    // Stage 2: ON DELETE switch lever and visual consequences
    if (state.stage === 2 && layout.lever) {
      const users = stationMap.get("users")!;
      const orders = stationMap.get("orders")!;
      const lever = layout.lever;
      const choice = drag?.kind === "lever" ? drag.previewAction : state.deleteChoice;
      const activeStop = lever.stops.find((s) => s.action === (choice ?? "restrict")) ?? lever.stops[0]!;
      const knobX = drag?.kind === "lever" ? drag.x : activeStop.x;
      const p1 = portMap.get("users.id")!;
      const p2 = portMap.get("orders.user_id")!;
      const midX = (p1.x + p2.x) / 2;
      const railY = p1.y;
      const carY = compact ? 186 : 186;
      const railColor =
        choice === "restrict"
          ? "var(--good)"
          : choice === "cascade"
            ? "var(--bad)"
            : choice === "set-null"
              ? "var(--level-2)"
              : "var(--ink-soft)";

      return (
        <>
          <text
            x={users.x + users.w / 2}
            y={users.y - 8}
            textAnchor="middle"
            fontSize={compact ? 11 : 12}
            fontWeight={700}
            fill="var(--bad)"
            fontFamily={fontBody}
          >
            {texts.deleteTargetNote}
          </text>
          {/* Rail between users and orders */}
          {choice === "set-null" ? (
            <>
              <path d={`M ${p1.x} ${railY} L ${midX - 24} ${railY}`} fill="none" stroke="var(--level-2)" strokeWidth={4} strokeDasharray="5 5" />
              <path d={`M ${midX + 24} ${railY} L ${p2.x} ${railY}`} fill="none" stroke="var(--level-2)" strokeWidth={4} strokeDasharray="5 5" />
              <line x1={midX - 10} y1={railY - 12} x2={midX + 10} y2={railY + 12} stroke="var(--level-2)" strokeWidth={3} strokeLinecap="round" />
            </>
          ) : (
            <>
              <path d={railPath(p1.x, railY, p2.x, p2.y)} fill="none" stroke="var(--line)" strokeWidth={11} strokeDasharray="4 9" />
              <path d={railPath(p1.x, railY, p2.x, p2.y)} fill="none" stroke={railColor} strokeWidth={4} />
            </>
          )}
          {/* Barrier for RESTRICT */}
          {choice === "restrict" && (
            <g>
              <rect x={midX - 7} y={railY - 26} width={14} height={52} rx={3} fill="var(--good)" stroke="var(--ink)" strokeWidth={1.5} />
              <line x1={midX - 5} y1={railY - 12} x2={midX + 5} y2={railY - 6} stroke="var(--surface)" strokeWidth={2.5} />
              <line x1={midX - 5} y1={railY + 4} x2={midX + 5} y2={railY + 10} stroke="var(--surface)" strokeWidth={2.5} />
            </g>
          )}
          {/* Order cars reflecting current policy */}
          {renderCargoCar(
            orders.x + orders.w * 0.32,
            choice === "set-null" ? carY + 16 : carY,
            texts.carOrder7,
            choice === "cascade" ? "var(--bad)" : choice === "set-null" ? "var(--level-2)" : "var(--good)",
            choice === "set-null" ? "var(--on-action)" : "var(--surface)",
            choice === "set-null" ? 6 : 0,
            choice === "cascade" ? 0.55 : 1,
            choice === "cascade",
          )}
          {renderCargoCar(
            orders.x + orders.w * 0.68 + (compact ? 6 : 0),
            choice === "set-null" ? carY + 26 : carY + 34,
            texts.carOrder8,
            choice === "cascade" ? "var(--bad)" : choice === "set-null" ? "var(--level-2)" : "var(--good)",
            choice === "set-null" ? "var(--on-action)" : "var(--surface)",
            choice === "set-null" ? -5 : 0,
            choice === "cascade" ? 0.55 : 1,
            choice === "cascade",
          )}
          {choice === "set-null" && (
            <g>
              <rect x={orders.x + orders.w / 2 - 58} y={carY - 30} width={116} height={20} rx={5} fill="var(--level-2)" />
              <text x={orders.x + orders.w / 2} y={carY - 16} textAnchor="middle" fontSize={10} fontWeight={700} fill="var(--on-action)" fontFamily={fontMono}>
                {texts.nullBadge}
              </text>
            </g>
          )}
          {/* Tactile 3-stop switch lever */}
          <g data-lever="on-delete" className={styles.erdLever} onPointerDown={(e) => handleLeverDown(lever, e)}>
            <text x={lever.x + lever.w / 2} y={lever.y - 12} textAnchor="middle" fontSize={compact ? 12 : 13.5} fontWeight={700} fill="var(--ink)" fontFamily={fontBody}>
              {texts.leverTitle}
            </text>
            <rect x={lever.x} y={lever.y} width={lever.w} height={lever.h} rx={16} fill="var(--surface)" stroke="var(--ink-soft)" strokeWidth={2} />
            <line
              x1={lever.stops[0]!.x}
              y1={lever.y + lever.h / 2}
              x2={lever.stops[lever.stops.length - 1]!.x}
              y2={lever.y + lever.h / 2}
              stroke="var(--line)"
              strokeWidth={10}
              strokeLinecap="round"
            />
            {lever.stops.map((stop) => {
              const isSelected = state.deleteChoice === stop.action;
              return (
                <g
                  key={stop.action}
                  data-lever-stop={stop.action}
                  className={styles.erdLeverStop}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onSelectDeleteAction(stop.action);
                  }}
                >
                  <rect
                    x={stop.x - (compact ? 42 : 52)}
                    y={lever.y}
                    width={compact ? 84 : 104}
                    height={lever.h + 44}
                    fill="transparent"
                  />
                  <circle
                    cx={stop.x}
                    cy={lever.y + lever.h / 2}
                    r={9}
                    fill={isSelected ? "var(--accent)" : "var(--ground)"}
                    stroke="var(--ink-soft)"
                    strokeWidth={2}
                  />
                  <text
                    x={stop.x}
                    y={lever.y + lever.h + 20}
                    textAnchor="middle"
                    fontSize={compact ? 11 : 12.5}
                    fontWeight={isSelected ? 800 : 600}
                    fill="var(--ink)"
                    fontFamily={fontBody}
                  >
                    {texts.deleteStops[stop.action].short}
                  </text>
                  <text
                    x={stop.x}
                    y={lever.y + lever.h + 36}
                    textAnchor="middle"
                    fontSize={compact ? 9.5 : 10.5}
                    fontWeight={600}
                    fill="var(--ink-soft)"
                    fontFamily={fontMono}
                  >
                    {texts.deleteStops[stop.action].code}
                  </text>
                </g>
              );
            })}
            {/* Draggable handle knob */}
            <circle
              cx={knobX}
              cy={lever.y + lever.h / 2}
              r={18}
              fill="var(--action)"
              stroke="var(--ink)"
              strokeWidth={2.5}
            />
            <circle cx={knobX} cy={lever.y + lever.h / 2} r={6} fill="var(--on-action)" />
          </g>
        </>
      );
    }

    // Stage 3: library-recall
    if (state.stage === 3) {
      const loans = stationMap.get("loans")!;
      const readers = stationMap.get("readers")!;
      const books = stationMap.get("books")!;
      const carY = compact ? loans.y + loans.h + 28 : loans.y + loans.h + 26;
      return (
        <>
          {state.derailed && (
            <g data-derailed="true">
              {renderCargoCar(loans.x + loans.w / 2 - 22, carY, texts.carLoan12, "var(--bad)", "var(--surface)", 16)}
            </g>
          )}
          {state.jammed && (
            <g data-jammed="true">
              <path
                d={railPath(readers.x + readers.w, readers.y + 42, books.x, books.y + 42)}
                fill="none"
                stroke="var(--bad)"
                strokeWidth={4}
                strokeDasharray="6 5"
              />
              {renderCargoCar((readers.x + readers.w + books.x) / 2, readers.y + 38, texts.carLoan12, "var(--bad)", "var(--surface)", -10)}
            </g>
          )}
          {!state.derailed && !state.jammed && (
            renderCargoCar(
              loans.x + loans.w / 2,
              carY,
              texts.carLoan12,
              state.stageSolved ? "var(--good)" : "var(--action)",
              state.stageSolved ? "var(--surface)" : "var(--on-action)",
            )
          )}
        </>
      );
    }

    return null;
  }

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      className={styles.erdSvg}
      role="group"
      aria-label={texts.sceneLabel}
      data-stage={state.stage}
      data-dragging={drag?.kind ?? undefined}
      onMouseDown={(event) => event.preventDefault()}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={cancelDrag}
    >
      {/* Subtle rail yard background */}
      <rect x={0} y={0} width={layout.width} height={layout.height} rx={10} fill="var(--paper)" />
      {/* Background tie strips */}
      <line x1={20} y1={layout.height - 26} x2={layout.width - 20} y2={layout.height - 26} stroke="var(--line)" strokeWidth={2} strokeDasharray="6 10" opacity={0.55} />
      <line x1={20} y1={layout.height - 16} x2={layout.width - 20} y2={layout.height - 16} stroke="var(--line)" strokeWidth={1.5} strokeDasharray="6 10" opacity={0.4} />

      {/* Stage 3 & Stage 0/1/3 committed rails */}
      {state.connections.map((conn) =>
        renderRail(conn.from, conn.to, `${conn.from}-${conn.to}`, "var(--good)", "N", "1"),
      )}

      {/* Stage details under/around cards */}
      {state.stage !== 0 && renderStageDetails()}

      {/* Stations */}
      {visibleStations.map((station) =>
        renderStationCard(station, {
          showReverseFlash:
            state.reverseFlashPort !== null &&
            ((state.stage === 0 && station.id === "users") ||
              (state.stage === 3 &&
                ((state.reverseFlashPort === "readers.id" && station.id === "readers") ||
                  (state.reverseFlashPort === "books.id" && station.id === "books")))),
          deleted:
            state.stage === 2 &&
            station.id === "users" &&
            (state.deleteChoice === "cascade" || state.deleteChoice === "set-null"),
        }),
      )}

      {/* Stage 0 cargo cars render above station cards so derail cars are never clipped */}
      {state.stage === 0 && renderStageDetails()}

      {/* Live floating junction card during drag */}
      {drag?.kind === "junction" && layout.junctionDock && (
        <g transform={`translate(${(drag.x - layout.junctionDock.x).toFixed(1)}, ${(drag.y - layout.junctionDock.y).toFixed(1)})`}>
          {renderStationCard(layout.junctionDock, { isDock: true, ghost: true, showPorts: false })}
        </g>
      )}

      {/* Live rubber-band rail during port drag */}
      {drag?.kind === "port" && (() => {
        const start = portMap.get(drag.from);
        if (!start) return null;
        const target = drag.hoverPort ? portMap.get(drag.hoverPort) : null;
        const endX = target ? target.x : drag.x;
        const endY = target ? target.y : drag.y;
        return (
          <g pointerEvents="none" data-live-rail="true">
            <path d={railPath(start.x, start.y, endX, endY)} fill="none" stroke="var(--action)" strokeWidth={5} strokeLinecap="round" strokeDasharray="8 6" />
            <circle cx={endX} cy={endY} r={8} fill="var(--action)" stroke="var(--ink)" strokeWidth={2} />
          </g>
        );
      })()}
    </svg>
  );
}
