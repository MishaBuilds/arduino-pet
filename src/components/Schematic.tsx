import { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import {
  components,
  connections,
  wireRoutes,
  arduinoPins,
  arduinoImageBox,
  breadboardHoles,
  breadboardSummary,
  breadboardImageBox,
  breadboardHoleById,
  hc595PinHoles,
  HC595_PIN_HOLE_TOLERANCE,
  componentBounds,
  ON_BOARD_COMPONENTS,
  assemblySteps,
  WIRE_COLORS,
} from '../data/electrical';
import { useI18n } from '../i18n/useI18n';
import { t } from '../i18n/ui';
import type { Theme } from '../i18n/ui';

/** Components physically mounted on the breadboard (drawn as hole glyphs). */
const ON_BOARD_SET = new Set(ON_BOARD_COMPONENTS);

/**
 * Label offset per on-board part, so coupled parts that share a 5-hole strip
 * (LDR+R10k, R220+buzzer, DHT+pull-up) never print their labels on each other.
 */
const ON_BOARD_LABEL: Record<string, { dx: number; dy: number; anchor: 'start' | 'middle' | 'end' }> = {
  ldr: { dx: -5, dy: 14, anchor: 'end' },
  r10k_ldr: { dx: 7, dy: -5, anchor: 'start' },
  tilt: { dx: 7, dy: 2, anchor: 'start' },
  r220_buzzer: { dx: 0, dy: -6, anchor: 'middle' },
  buzzer: { dx: 9, dy: 12, anchor: 'start' },
  dht: { dx: 3, dy: 8, anchor: 'start' },
  r10k_dht: { dx: 0, dy: 10, anchor: 'middle' },
};

/** Column ids in visual left-to-right order (98, 99, 1..62). */
const debugColumns = [...breadboardHoles]
  .filter((h) => h.zone.startsWith('main-'))
  .sort((a, b) => a.local.x - b.local.x)
  .filter((h, i, arr) => i === 0 || Math.abs(h.local.x - arr[i - 1].local.x) > 1e-9)
  .map((h) => ({ column: h.column, world: h.world }));

const debugRows = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'].map((letter) => {
  const hole = breadboardHoles.find((h) => h.row === letter)!;
  return { letter, y: hole.world.y, x: breadboardSummary.gridExtent.world.left };
});

const grid = breadboardSummary.gridExtent.world;
const gap = breadboardSummary.centralGap;
const hc595 = components.find((c) => c.id === 'hc595')!;

const MIN_SCALE = 0.3;
const MAX_SCALE = 4;
const FIT_PADDING = 24;

/** Resolve a Fritzing asset under the configured Vite base path. */
const asset = (file: string) => `${import.meta.env.BASE_URL}fritzing/${file}`;

interface SceneBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

/**
 * Bounding box of every rendered element in world coordinates. The old fixed
 * 1200x560 canvas cut off the right edge (LCD ends at x = 1360), so fit uses
 * the real extents of images, component bodies, pins and wire points.
 */
const SCENE_BOUNDS: SceneBounds = (() => {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  };
  const addBox = (x: number, y: number, w: number, h: number) => {
    add(x, y);
    add(x + w, y + h);
  };

  addBox(arduinoImageBox.x, arduinoImageBox.y, arduinoImageBox.w, arduinoImageBox.h);
  addBox(breadboardImageBox.x, breadboardImageBox.y, breadboardImageBox.w, breadboardImageBox.h);
  for (const c of components) {
    const b = componentBounds(c);
    addBox(b.x, b.y, b.w, b.h);
  }
  for (const p of arduinoPins) add(p.x, p.y);
  // Every wire vertex, including the extreme parallel lanes, is part of the
  // fitted scene. The extra 3 px covers the 2-4 px wire stroke itself.
  for (const wr of wireRoutes) {
    for (const p of wr.points) {
      add(p.x - 3, p.y - 3);
      add(p.x + 3, p.y + 3);
    }
  }

  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
})();

interface ViewState {
  scale: number;
  tx: number;
  ty: number;
}

const wireRouteById = new Map(wireRoutes.map((wr) => [wr.connectionId, wr]));

/**
 * Bounds of one assembly step: every wire vertex of its connections plus the
 * bodies of its parts. The breadboard is skipped so a local group of holes
 * does not zoom out to the whole 830-socket board.
 */
function stepBounds(index: number): SceneBounds | null {
  const step = assemblySteps[index];
  if (!step) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  };

  for (const cid of step.connectionIds) {
    const wr = wireRouteById.get(cid);
    if (!wr) continue;
    for (const p of wr.points) {
      add(p.x - 3, p.y - 3);
      add(p.x + 3, p.y + 3);
    }
  }
  for (const id of step.components) {
    if (id === 'breadboard') continue;
    const c = components.find((item) => item.id === id);
    if (!c) continue;
    const b = componentBounds(c);
    add(b.x, b.y);
    add(b.x + b.w, b.y + b.h);
  }
  if (!Number.isFinite(minX)) return null;
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

interface SchematicProps {
  /** null = overview mode, everything at full brightness. */
  highlightedComponents?: ReadonlySet<string> | null;
  highlightedConnections?: ReadonlySet<string> | null;
  /** Wire focused from the assembly guide (hover or click). */
  focusedConnectionId?: string | null;
  onHoverConnection?: (id: string | null) => void;
  onSelectConnection?: (id: string) => void;
  /** Active assembly step (index), used by "hide future" and "zoom to step". */
  activeStep?: number | null;
  /** Hide wires and parts that only appear after the active step. */
  hideFuture?: boolean;
  /** Current theme: 'light' | 'dark'. In dark mode black/dark GND wires are drawn light gray. */
  theme?: Theme;
}

const connectionById = new Map(connections.map((c) => [c.id, c]));

function endpointLabel(componentId: string, pinId: string): string {
  if (componentId === 'arduino') return `Arduino · ${pinId}`;
  const component = components.find((c) => c.id === componentId);
  if (!component) return `${componentId} · ${pinId}`;
  const pin = component.pins.find((p) => p.id === pinId);
  return `${component.short} · ${pin?.label ?? pinId}`;
}

/** Midpoint of the longest polyline segment: a stable place for the focus tag. */
function focusLabelPoint(points: { x: number; y: number }[]) {
  let best = { x: points[0]?.x ?? 0, y: points[0]?.y ?? 0, length: -1 };
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length > best.length) {
      best = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, length };
    }
  }
  return best;
}

export function Schematic({
  highlightedComponents = null,
  highlightedConnections = null,
  focusedConnectionId = null,
  onHoverConnection,
  onSelectConnection,
  activeStep = null,
  hideFuture = false,
  theme = 'light',
}: SchematicProps) {
  const { lang } = useI18n();

  // Dark-mode text colors so labels and outlines stay readable on the dark canvas.
  const textColor = theme === 'dark' ? '#f8fafc' : '#111';
  const pinFill = theme === 'dark' ? '#fbbf24' : '#fbbf24';
  const pinStroke = theme === 'dark' ? '#d97706' : '#92400e';
  const pinTextFill = theme === 'dark' ? '#fde68a' : '#fde68a';
  const pinTextStroke = theme === 'dark' ? '#78350f' : '#78350f';
  const [view, setView] = useState<ViewState>({ scale: 0.9, tx: 0, ty: 0 });
  const { scale, tx, ty } = view;
  const [debug, setDebug] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const last = useRef({ x: 0, y: 0 });
  const touches = useRef<{ id: number; x: number; y: number }[]>([]);
  const pinchDist = useRef<number | null>(null);

  // Highlighting helpers: the breadboard stays readable, active items stay at
  // 100%, everything else is dimmed so the current assembly step stands out.
  const compOpacity = (id: string) => {
    if (!highlightedComponents) return 1;
    if (id === 'breadboard') return 0.92;
    return highlightedComponents.has(id) ? 1 : 0.18;
  };
  const arduinoOpacity = !highlightedComponents ? 1 : highlightedComponents.has('arduino') ? 1 : 0.4;

  // "Hide future steps": render only wires and parts introduced up to the
  // active step. Past wires stay visible but muted; the active step is bright.
  const limitStep = hideFuture && activeStep !== null ? activeStep : null;
  const visibleConnectionIds = useMemo(() => {
    if (limitStep === null) return null;
    const ids = new Set<string>();
    for (let i = 0; i <= limitStep; i += 1) {
      for (const id of assemblySteps[i].connectionIds) ids.add(id);
    }
    return ids;
  }, [limitStep]);
  const visibleComponentIds = useMemo(() => {
    if (limitStep === null) return null;
    const ids = new Set<string>(['arduino', 'breadboard']);
    for (let i = 0; i <= limitStep; i += 1) {
      for (const id of assemblySteps[i].components) ids.add(id);
      for (const cid of assemblySteps[i].connectionIds) {
        const c = connectionById.get(cid);
        if (!c) continue;
        ids.add(c.from.component);
        ids.add(c.to.component);
      }
    }
    return ids;
  }, [limitStep]);

  const zoomTarget = useMemo(
    () => (activeStep === null ? null : stepBounds(activeStep)),
    [activeStep]
  );

  const zoomStep = useCallback(() => {
    const el = containerRef.current;
    if (!zoomTarget || !el) return;
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (w <= 0 || h <= 0) return;
    const pad = 40;
    const scaleToFit = Math.min(
      Math.min(MAX_SCALE, Math.max(MIN_SCALE, (w - pad * 2) / Math.max(zoomTarget.width, 1))),
      Math.min(MAX_SCALE, Math.max(MIN_SCALE, (h - pad * 2) / Math.max(zoomTarget.height, 1)))
    );
    const cx = (zoomTarget.minX + zoomTarget.maxX) / 2;
    const cy = (zoomTarget.minY + zoomTarget.maxY) / 2;
    setView({ scale: scaleToFit, tx: w / 2 - cx * scaleToFit, ty: h / 2 - cy * scaleToFit });
  }, [zoomTarget]);

  const fitView = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (w <= 0 || h <= 0) return;
    const s = Math.min(
      (w - FIT_PADDING * 2) / SCENE_BOUNDS.width,
      (h - FIT_PADDING * 2) / SCENE_BOUNDS.height
    );
    const cx = (SCENE_BOUNDS.minX + SCENE_BOUNDS.maxX) / 2;
    const cy = (SCENE_BOUNDS.minY + SCENE_BOUNDS.maxY) / 2;
    setView({ scale: s, tx: w / 2 - cx * s, ty: h / 2 - cy * s });
  }, []);

  const zoomAt = useCallback((mx: number, my: number, factor: number) => {
    setView((prev) => {
      const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, prev.scale * factor));
      if (next === prev.scale) return prev;
      const ratio = next / prev.scale;
      return {
        scale: next,
        tx: mx - ratio * (mx - prev.tx),
        ty: my - ratio * (my - prev.ty),
      };
    });
  }, []);

  const zoomFromCenter = useCallback((factor: number) => {
    const el = containerRef.current;
    if (!el) return;
    zoomAt(el.clientWidth / 2, el.clientHeight / 2, factor);
  }, [zoomAt]);

  // Fit on first layout and refit whenever the viewport/container changes.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(fitView);
    observer.observe(el);
    fitView();
    return () => observer.disconnect();
  }, [fitView]);

  // React wheel listeners are passive; bind a native non-passive handler so
  // preventDefault actually stops page scrolling.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, e.deltaY < 0 ? 1.12 : 0.89);
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [zoomAt]);

  const onDown = (e: React.MouseEvent) => {
    e.preventDefault();
    dragging.current = true;
    last.current = { x: e.clientX, y: e.clientY };
  };
  const onMove = (e: React.MouseEvent) => {
    if (!dragging.current) return;
    const dx = e.clientX - last.current.x;
    const dy = e.clientY - last.current.y;
    setView((prev) => ({ ...prev, tx: prev.tx + dx, ty: prev.ty + dy }));
    last.current = { x: e.clientX, y: e.clientY };
  };
  const onUp = () => { dragging.current = false; };

  // touch
  const onTouchStart = (e: React.TouchEvent) => {
    touches.current = Array.from(e.touches).map((t) => ({ id: t.identifier, x: t.clientX, y: t.clientY }));
    if (touches.current.length === 2) {
      const d = Math.hypot(touches.current[0].x - touches.current[1].x, touches.current[0].y - touches.current[1].y);
      pinchDist.current = d;
    }
  };
  const onTouchMove = (e: React.TouchEvent) => {
    e.preventDefault();
    const pts = Array.from(e.touches).map((t) => ({ id: t.identifier, x: t.clientX, y: t.clientY }));
    if (pts.length === 1 && touches.current.length === 1) {
      const dx = pts[0].x - touches.current[0].x;
      const dy = pts[0].y - touches.current[0].y;
      setView((prev) => ({ ...prev, tx: prev.tx + dx, ty: prev.ty + dy }));
    } else if (pts.length === 2 && pinchDist.current) {
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const factor = d / pinchDist.current;
      const cx = (pts[0].x + pts[1].x) / 2;
      const cy = (pts[0].y + pts[1].y) / 2;
      const el = containerRef.current;
      const rect = el?.getBoundingClientRect();
      const mx = rect ? cx - rect.left : cx;
      const my = rect ? cy - rect.top : cy;
      zoomAt(mx, my, factor);
      pinchDist.current = d;
    }
    touches.current = pts;
  };
  const onTouchEnd = () => { touches.current = []; pinchDist.current = null; };

  return (
    <div
      ref={containerRef}
      className="canvas"
      draggable={false}
      onDragStart={(e) => e.preventDefault()}
      onMouseDown={onDown}
      onMouseMove={onMove}
      onMouseUp={onUp}
      onMouseLeave={onUp}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
    >
      <div className="controls">
        <button onClick={() => zoomFromCenter(1.2)}>+</button>
        <button onClick={() => zoomFromCenter(0.8)}>−</button>
        <button onClick={fitView}>{t(lang, 'fit')}</button>
        <button onClick={zoomStep} disabled={!zoomTarget} title={t(lang, 'zoomStepTitle')}>
          {t(lang, 'zoomStep')}
        </button>
        <button onClick={() => setDebug((d) => !d)}>{debug ? t(lang, 'hideDots') : t(lang, 'dots')}</button>
      </div>
      <svg className="canvas-svg" width="100%" height="100%">
        <g transform={`translate(${tx},${ty}) scale(${scale})`}>
          {/* Arduino (Fritzing asset) */}
          <g opacity={arduinoOpacity}>
            <image href={asset('arduino_uno.svg')} x={arduinoImageBox.x} y={arduinoImageBox.y}
              width={arduinoImageBox.w} height={arduinoImageBox.h} preserveAspectRatio="xMidYMid meet" />
            {arduinoPins.map((p) => {
              const topRow = p.y < 150;
              return (
                <g key={p.id}>
                  <rect x={p.x - 2.5} y={p.y - 2.5} width={5} height={5} fill={pinFill} stroke={pinStroke} />
                  <text
                    transform={`translate(${p.x},${topRow ? p.y - 6 : p.y + 6}) rotate(-90)`}
                    textAnchor={topRow ? 'start' : 'end'}
                    fill={pinTextFill}
                    stroke={pinTextStroke}
                    strokeWidth={0.6}
                    paintOrder="stroke"
                    fontSize={6}
                  >
                    {p.label}
                  </text>
                </g>
              );
            })}
          </g>

          {/* Breadboard (Fritzing asset) — kept readable even when dimmed */}
          <g opacity={compOpacity('breadboard')}>
            <image href={asset('breadboard.svg')} x={breadboardImageBox.x} y={breadboardImageBox.y}
              width={breadboardImageBox.w} height={breadboardImageBox.h} preserveAspectRatio="xMidYMid meet" />
          </g>

          {/* Components (Fritzing assets where available; on-board parts are
              drawn as small glyphs exactly over their breadboard holes) */}
          {components.filter((c) => c.id !== 'breadboard' && (!visibleComponentIds || visibleComponentIds.has(c.id))).map((c) => {
            const img =
              c.id === 'hc595' ? asset('74HC595_bb.svg') :
              c.id === 'matrix' ? asset('matrix.svg') :
              c.id === 'lcd' ? asset('lcd_i2c.svg') :
              c.id === 'mic' ? asset('microphone.svg') :
              null;
            const onBoard = ON_BOARD_SET.has(c.id);
            return (
              <g key={c.id} data-component-id={c.id} opacity={compOpacity(c.id)}>
                {img ? (
                  <image href={img} x={c.x} y={c.y} width={c.w} height={c.h} preserveAspectRatio="xMidYMid meet" />
                ) : c.id === 'r1k_pool' ? (
                  // Eight vertical resistor bodies across the central groove,
                  // one per column 13..20, labelled R1..R8 beside each body.
                  <g>
                    {Array.from({ length: 8 }, (_, index) => {
                      const leadL = c.pins.find((p) => p.id === `R${index + 1}L`)!;
                      const leadR = c.pins.find((p) => p.id === `R${index + 1}R`)!;
                      const midY = (leadL.y + leadR.y) / 2;
                      return (
                        <g key={index}>
                          <rect
                            x={leadL.x - 2.4}
                            y={leadL.y}
                            width={4.8}
                            height={leadR.y - leadL.y}
                            rx={2}
                            fill="#fde68a"
                            stroke="#92400e"
                            strokeWidth={0.7}
                          />
                          <text x={leadL.x + 3.6} y={midY + 1.4} fontSize={3.8} fill="#78350f">
                            R{index + 1}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                ) : onBoard ? (
                  // Generic on-board glyph: a thick lead line between the pins
                  // for 2-pin parts, a small body for the buzzer / DHT11.
                  <g>
                    {c.id === 'buzzer' ? (
                      <g>
                        <circle
                          cx={(c.pins[0].x + c.pins[1].x) / 2}
                          cy={(c.pins[0].y + c.pins[1].y) / 2}
                          r={7}
                          fill="#fecaca" stroke="#b91c1c" strokeWidth={1.4}
                        />
                        <circle
                          cx={(c.pins[0].x + c.pins[1].x) / 2}
                          cy={(c.pins[0].y + c.pins[1].y) / 2}
                          r={2.6}
                          fill="#b91c1c"
                        />
                      </g>
                    ) : c.pins.length === 2 ? (
                      <g>
                        <line
                          x1={c.pins[0].x} y1={c.pins[0].y} x2={c.pins[1].x} y2={c.pins[1].y}
                          stroke="#92400e" strokeWidth={4.6} strokeLinecap="round"
                        />
                        <line
                          x1={c.pins[0].x} y1={c.pins[0].y} x2={c.pins[1].x} y2={c.pins[1].y}
                          stroke="#fde68a" strokeWidth={2.6} strokeLinecap="round"
                        />
                      </g>
                    ) : (
                      <rect
                        x={(Math.min(...c.pins.map((p) => p.x)) + Math.max(...c.pins.map((p) => p.x))) / 2 - 4.5}
                        y={(Math.min(...c.pins.map((p) => p.y)) + Math.max(...c.pins.map((p) => p.y))) / 2 - 3.5}
                        width={9} height={7} rx={2}
                        fill="#fbcfe8" stroke="#9d174d" strokeWidth={1}
                      />
                    )}
                  </g>
                ) : (
                  <rect x={c.x} y={c.y} width={c.w} height={c.h} rx={4} fill="#ffffff" stroke="#444" strokeWidth={1.5} />
                )}
                {/* hc595 sits in the breadboard with pins on both rows: its label
                    goes to the left of the body so it never covers the top pins.
                    On-board parts get a compact offset label (see ON_BOARD_LABEL). */}
                {(() => {
                  if (c.id === 'hc595') {
                    return (
                      <text x={c.x - 5} y={c.y + c.h / 2 + 3} textAnchor="end" fontSize={9} fontWeight="bold" fill={textColor}>
                        {c.short}
                      </text>
                    );
                  }
                  if (onBoard) {
                    if (c.id === 'r1k_pool') return null; // per-bar R1..R8 labels
                    const lbl = ON_BOARD_LABEL[c.id] ?? { dx: 6, dy: -5, anchor: 'start' as const };
                    const xs = c.pins.map((p) => p.x);
                    const ys = c.pins.map((p) => p.y);
                    return (
                      <text
                        x={(Math.min(...xs) + Math.max(...xs)) / 2 + lbl.dx}
                        y={(Math.min(...ys) + Math.max(...ys)) / 2 + lbl.dy}
                        textAnchor={lbl.anchor}
                        fontSize={5.5}
                        fontWeight="bold"
                        fill={textColor}
                      >
                        {c.short}
                      </text>
                    );
                  }
                  return (
                    <text x={c.x + c.w / 2} y={c.y - 4} textAnchor="middle" fontSize={9} fontWeight="bold" fill={textColor}>
                      {c.short}
                    </text>
                  );
                })()}
                {c.pins.map((p) => (
                  <g key={p.id}>
                    {!onBoard && <circle cx={p.x} cy={p.y} r={3} fill="#222" />}
                  </g>
                ))}
              </g>
            );
          })}

          {/* Wires: the focused wire is painted last so its halo and label sit on top. */}
          {[...wireRoutes]
            .filter((wr) => !visibleConnectionIds || visibleConnectionIds.has(wr.connectionId))
            .sort((a, b) => Number(a.connectionId === focusedConnectionId) - Number(b.connectionId === focusedConnectionId))
            .map((wr) => {
              const conn = connectionById.get(wr.connectionId)!;
              const pts = wr.points.map((p) => `${p.x},${p.y}`).join(' ');
              const isGround = conn.color === WIRE_COLORS.ground;
              const wireColor = theme === 'dark' && isGround ? '#cbd5e1' : conn.color;
              const focused = focusedConnectionId === wr.connectionId;
              const active = focused || (focusedConnectionId
                ? false
                : highlightedConnections
                  ? highlightedConnections.has(wr.connectionId)
                  : false);
              const groupOpacity = focusedConnectionId
                ? focused ? 1 : 0.06
                : visibleConnectionIds
                  ? active ? 1 : 0.45
                  : !highlightedConnections ? 1 : active ? 1 : 0.13;
              const width = focused ? 4.5 : active ? 3.2 : 2;
              const lineOpacity = focusedConnectionId || highlightedConnections ? 1 : 0.9;
              return (
                <g key={wr.connectionId} data-connection-id={wr.connectionId} data-bundle={wr.bundle} opacity={groupOpacity}>
                  {active && (
                    <polyline
                      points={pts}
                      fill="none"
                      stroke={focused ? '#f59e0b' : '#facc15'}
                      strokeWidth={focused ? 10 : 6}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      opacity={focused ? 0.7 : 0.5}
                    />
                  )}
                  <polyline points={pts} fill="none" stroke={wireColor} strokeWidth={width}
                    strokeLinejoin="round" strokeLinecap="round" opacity={lineOpacity} />
                  <polyline
                    points={pts}
                    fill="none"
                    stroke="rgba(0,0,0,0)"
                    strokeWidth={12}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    pointerEvents="stroke"
                    style={{ cursor: 'pointer' }}
                    onMouseEnter={() => onHoverConnection?.(wr.connectionId)}
                    onMouseLeave={() => onHoverConnection?.(null)}
                    onClick={(event) => {
                      event.stopPropagation();
                      onSelectConnection?.(wr.connectionId);
                    }}
                  >
                    <title>
                      {endpointLabel(conn.from.component, conn.from.pin)} → {endpointLabel(conn.to.component, conn.to.pin)}
                    </title>
                  </polyline>
                  {focused && wr.points.length >= 2 && (() => {
                    const first = wr.points[0];
                    const last = wr.points[wr.points.length - 1];
                    const tag = focusLabelPoint(wr.points);
                    const label = `${endpointLabel(conn.from.component, conn.from.pin)} → ${endpointLabel(conn.to.component, conn.to.pin)}`;
                    const tagWidth = Math.max(76, label.length * 3.6 + 8);
                    return (
                      <g>
                        <circle cx={first.x} cy={first.y} r={5.5} fill="none" stroke="#f59e0b" strokeWidth={2} />
                        <circle cx={last.x} cy={last.y} r={5.5} fill="none" stroke="#f59e0b" strokeWidth={2} />
                        <g transform={`translate(${tag.x},${tag.y})`}>
                          <rect
                            x={-tagWidth / 2}
                            y={-11}
                            width={tagWidth}
                            height={13}
                            rx={2.5}
                            fill="#0f172a"
                            stroke="#f59e0b"
                            strokeWidth={0.8}
                            opacity={0.94}
                          />
                          <text textAnchor="middle" y={-3} fontSize={6.2} fill="#f8fafc" fontWeight="600">
                            {label}
                          </text>
                        </g>
                      </g>
                    );
                  })()}
                </g>
              );
            })}

          {debug && (
            <g opacity={highlightedComponents ? 0.25 : 1}>
              {/* Central gap */}
              <rect
                x={grid.left}
                y={gap.worldTopY}
                width={grid.right - grid.left}
                height={gap.worldBottomY - gap.worldTopY}
                fill="rgba(239,68,68,0.10)"
                stroke="#ef4444"
                strokeWidth={0.5}
                strokeDasharray="2 2"
              />
              <text
                x={(grid.left + grid.right) / 2}
                y={(gap.worldTopY + gap.worldBottomY) / 2 + 1.2}
                textAnchor="middle"
                fontSize={3.6}
                fill="#991b1b"
              >
                {lang === 'en' ? `central gap: ${gap.localHeight} local / ${gap.worldHeight.toFixed(2)} world` : `центральный разрыв: ${gap.localHeight} local / ${gap.worldHeight.toFixed(2)} world`}
              </text>

              {/* Row labels */}
              {debugRows.map((row) => (
                <text key={`row-${row.letter}`} x={row.x - 6} y={row.y + 1.2} textAnchor="end"
                  fontSize={3.2} fontWeight="bold" fill="#0f172a">
                  {row.letter}
                </text>
              ))}

              {/* Column labels */}
              {debugColumns.map((col) => (
                <text key={`col-${col.column}`} x={col.world.x} y={grid.top - 3.5} textAnchor="middle"
                  fontSize={2.2} fill="#0f172a">
                  {col.column}
                </text>
              ))}

              {/* Power rails: row guide plus the two independent 25-hole buses */}
              {Object.entries(breadboardSummary.railRows).map(([row, info]) => {
                const rowHoles = breadboardHoles
                  .filter((h) => h.row === row)
                  .sort((a, b) => a.local.x - b.local.x);
                const first = rowHoles[0];
                const last = rowHoles[rowHoles.length - 1];
                return (
                  <g key={`rail-${row}`}>
                    <line x1={first.world.x} y1={info.worldY} x2={last.world.x} y2={info.worldY}
                      stroke="#f59e0b" strokeWidth={0.8} opacity={0.5} />
                    <text x={grid.left - 6} y={info.worldY + 1.2} textAnchor="end"
                      fontSize={3.2} fontWeight="bold" fill="#92400e">
                      {row}
                    </text>
                    {info.segments.map((seg) => {
                      const a = breadboardHoleById[seg.from];
                      const b = breadboardHoleById[seg.to];
                      return (
                        <text key={seg.bus} x={(a.world.x + b.world.x) / 2}
                          y={info.worldY + (row === 'W' || row === 'X' ? -2.2 : 4)}
                          textAnchor="middle" fontSize={2.4} fill="#92400e">
                          {seg.from}–{seg.to}
                        </text>
                      );
                    })}
                  </g>
                );
              })}

              {/* Exact hole centres, straight from the SVG circle coordinates */}
              {breadboardHoles.map((hole) => (
                <circle key={`hole-${hole.id}`} cx={hole.world.x} cy={hole.world.y} r={0.8}
                  fill={hole.zone.startsWith('rail-') ? '#f59e0b' : '#0ea5e9'} opacity={0.85} />
              ))}

              {/* 74HC595 physical pins and pin/hole coincidence rings */}
              {hc595.pins.map((pin) => {
                const holeId = hc595PinHoles[pin.id];
                const hole = holeId ? breadboardHoleById[holeId] : null;
                const distance = hole ? Math.hypot(pin.x - hole.world.x, pin.y - hole.world.y) : Infinity;
                const coincidence = hole && distance <= HC595_PIN_HOLE_TOLERANCE;
                return (
                  <g key={`hc-${pin.id}`}>
                    <line x1={pin.x - 2} y1={pin.y} x2={pin.x + 2} y2={pin.y} stroke="#dc2626" strokeWidth={0.6} />
                    <line x1={pin.x} y1={pin.y - 2} x2={pin.x} y2={pin.y + 2} stroke="#dc2626" strokeWidth={0.6} />
                    <text x={pin.x} y={pin.y - 2.8} textAnchor="middle" fontSize={2.1} fill="#7f1d1d">
                      {pin.connector?.replace('connector', '').replace('terminal', '')}
                    </text>
                    {coincidence && (
                      <circle cx={hole.world.x} cy={hole.world.y} r={1.5} fill="none"
                        stroke="#16a34a" strokeWidth={0.55} />
                    )}
                  </g>
                );
              })}

              {/* Existing Arduino/component/wire reference markers */}
              {arduinoPins.map((p) => (
                <g key={p.id}>
                  <circle cx={p.x} cy={p.y} r={3.5} fill="red" opacity={0.85} />
                  <text x={p.x + 5} y={p.y - 4} fontSize={4} fill="#7f1d1d">{p.connector ?? p.id}</text>
                </g>
              ))}
              {components.filter((c) => c.id !== 'breadboard').flatMap((c) => c.pins.map((p) => (
                <g key={c.id + p.id}>
                  <circle cx={p.x} cy={p.y} r={3.5} fill="blue" opacity={0.85} />
                  <text x={p.x + 5} y={p.y - 4} fontSize={4} fill="#1e3a8a">{p.connector ?? p.id}</text>
                </g>
              )))}
              {wireRoutes.flatMap((wr) => wr.points.map((pt, i) => (
                <circle key={wr.connectionId + i} cx={pt.x} cy={pt.y} r={2} fill="lime" opacity={0.9} />
              )))}
            </g>
          )}
        </g>
      </svg>
    </div>
  );
}
