// Единый источник данных для электрической схемы проекта «Arduino Pet».
// Визуальная схема, таблица соединений, шаги сборки и тесты используют одни и те же структуры.

import connectorGeometry from './connector-geometry.json';
import breadboardGeometryJson from './breadboard-geometry.json';

export type PinSide = 'left' | 'right' | 'top' | 'bottom';

export interface ArduinoPin {
  id: string;
  label: string;
  kind: 'digital' | 'analog' | 'power' | 'i2c';
  x: number;
  y: number;
  /** Real Fritzing connector element id, resolved from the FZP + SVG. */
  connector?: string;
}

export interface ComponentPin {
  id: string;
  label: string;
  x: number;
  y: number;
  /** Real Fritzing connector element id, when confirmed. */
  connector?: string;
}

export interface ComponentDef {
  id: string;
  name: string;
  short: string;
  x: number;
  y: number;
  w: number;
  h: number;
  pins: ComponentPin[];
}

export interface Connection {
  id: string;
  from: { component: string; pin: string };
  to: { component: string; pin: string };
  color: string;
  purpose: string;
  resistor?: string;
  awg?: string;
}

export type WireBundle = 'matrix-row' | 'matrix-col' | 'hc595' | 'power' | 'sensor' | 'i2c' | 'buzzer';

export interface WireRoute {
  connectionId: string;
  points: { x: number; y: number }[];
  /** Logical bundle used by the layout tests and for colour/legibility checks. */
  bundle?: WireBundle;
  /** Coordinate of the dedicated parallel lane (x for vertical, y for horizontal). */
  lane?: number;
}

export interface AssemblyStep {
  id: string;
  title: string;
  components: string[];
  connectionIds: string[];
  explanation: string;
  warnings?: string[];
  check: string;
}

// ---------- Arduino UNO R3 pins ----------
export const arduinoPins: ArduinoPin[] = [
  { id: 'D13', label: 'D13', kind: 'digital', x: 300, y: 90 },
  { id: 'D12', label: 'D12', kind: 'digital', x: 300, y: 110 },
  { id: 'D11', label: 'D11 (PWM)', kind: 'digital', x: 300, y: 130 },
  { id: 'D10', label: 'D10 (PWM)', kind: 'digital', x: 300, y: 150 },
  { id: 'D9', label: 'D9 (PWM)', kind: 'digital', x: 300, y: 170 },
  { id: 'D8', label: 'D8', kind: 'digital', x: 300, y: 190 },
  { id: 'D7', label: 'D7', kind: 'digital', x: 300, y: 210 },
  { id: 'D6', label: 'D6 (PWM)', kind: 'digital', x: 300, y: 230 },
  { id: 'D5', label: 'D5 (PWM)', kind: 'digital', x: 300, y: 250 },
  { id: 'D4', label: 'D4', kind: 'digital', x: 300, y: 270 },
  { id: 'D3', label: 'D3 (PWM)', kind: 'digital', x: 300, y: 290 },
  { id: 'D2', label: 'D2', kind: 'digital', x: 300, y: 310 },
  { id: 'A5', label: 'A5 (SCL)', kind: 'i2c', x: 300, y: 330 },
  { id: 'A4', label: 'A4 (SDA)', kind: 'i2c', x: 300, y: 350 },
  { id: 'A3', label: 'A3', kind: 'analog', x: 300, y: 370 },
  { id: 'A2', label: 'A2', kind: 'analog', x: 300, y: 390 },
  { id: 'A1', label: 'A1', kind: 'analog', x: 300, y: 410 },
  { id: 'A0', label: 'A0', kind: 'analog', x: 300, y: 430 },
  { id: '5V', label: '5V', kind: 'power', x: 300, y: 450 },
  { id: 'GND', label: 'GND', kind: 'power', x: 300, y: 470 },
];

export const arduinoPinById = Object.fromEntries(arduinoPins.map((p) => [p.id, p]));

// ---------- Wire lane geometry ----------
export const WIRE_LANE_SPACING = 6;

/** First column of the 8 × 1 kOhm pool (right of the 74HC595 on cols 4..11). */
const R1K_POOL_COL0 = 13;

/**
 * Rail polarity comes from the breadboard.svg artwork itself. The file is
 * authored upside-down (root flip translate(0,151.2) scale(1,-1)), so the
 * printed lines land at screen y = 151.2 − raw: red (#FF0000, raw 19.2 and
 * 148.799) at screen 132.0 and 2.4, blue (#0000FF, raw 2.4 and 132) at 148.8
 * and 19.2. The red line hugs W (top outer, y 7.2) and Y (bottom inner,
 * y 136.8); the blue line hugs X (14.4) and Z (144). So W/Y are the +5 V
 * rails, X/Z the GND rails.
 */
export const RAIL_PLUS_ROWS = ['W', 'Y'] as const;
export const RAIL_MINUS_ROWS = ['X', 'Z'] as const;

/** Rail holes (breadboard pins) used by the connections below. */
const RAIL_HOLE_PINS = [
  'Y3', 'Z3', 'Y5', 'Z5', 'W5', 'X5', // power entry (Y3/Z3) + top-rail jumpers from Y5/Z5 — one plug per hole
  'W4', 'X7', 'W10', 'Z11', // HC595 VCC / OE / MR / GND
  'W23', 'X25', // LDR divider rails
  'Z28', // tilt GND
  'X33', // buzzer GND
  'W34', 'X36', 'W37', // DHT11 + pull-up rails
  'Y40', 'Z41', // microphone module rails
  'Y45', 'Z46', // LCD rails
];

/**
 * Real breadboard holes for every component mounted on the board. Each pin
 * of a multi-pin part sits in its own 5-hole group (never two pins of one
 * part in the same vertical strip).
 */
const ON_BOARD_HOLES: Record<string, Record<string, string>> = {
  ldr: { A: 'E23', B: 'F23' },
  // Horizontal leg along row H (h23 -> h25): no diagonal across the groove.
  // X shares the F23..J23 group with ldr.B (the A0 node); Y lands on rail X25
  // in the same column.
  r10k_ldr: { X: 'H23', Y: 'H25' },
  tilt: { P1: 'E27', P2: 'F28' },
  r220_buzzer: { X: 'E30', Y: 'F30' },
  buzzer: { PLUS: 'H30', MINUS: 'E33' }, // PLUS shares the F30..J30 group with r220.Y; MINUS in col 33 so the GND jumper to X33 stays in one column
  // Real DHT11 pins stand in one straight line with 1-column pitch (lower half):
  dht: { VCC: 'F34', DATA: 'F35', GND: 'F36' },
  r10k_dht: { X: 'H35', Y: 'H37' }, // X shares the F35..J35 group with dht.DATA
  r1k_pool: Object.fromEntries(
    Array.from({ length: 8 }, (_, i) => [
      [`R${i + 1}L`, `E${R1K_POOL_COL0 + i}`],
      [`R${i + 1}R`, `F${R1K_POOL_COL0 + i}`],
    ]).flat(),
  ),
};

/** Component ids physically mounted on the breadboard. */
export const ON_BOARD_COMPONENTS = ['hc595', ...Object.keys(ON_BOARD_HOLES)];

// ---------- Components on breadboard ----------
export const components: ComponentDef[] = [
  {
    // Mirrors breadboardModel.placement so layout tests and the renderer agree.
    id: 'breadboard', name: 'Макетная плата 830 точек (Fritzing SVG)', short: 'BB',
    ...breadboardGeometryJson.placement,
    pins: [
      { id: 'RAIL_+', label: '+5V rail', x: 440, y: 80 },
      { id: 'RAIL_-', label: 'GND rail', x: 440, y: 460 },
    ],
  },
  {
    id: 'hc595', name: 'SN74HC595N', short: 'U1', x: 0, y: 0, w: 0, h: 0,
    pins: [
      { id: 'Q1', label: 'Q1', x: 560, y: 145 }, { id: 'Q2', label: 'Q2', x: 560, y: 160 },
      { id: 'Q3', label: 'Q3', x: 560, y: 175 }, { id: 'Q4', label: 'Q4', x: 560, y: 190 },
      { id: 'Q5', label: 'Q5', x: 560, y: 205 }, { id: 'Q6', label: 'Q6', x: 560, y: 220 },
      { id: 'Q7', label: 'Q7', x: 560, y: 235 }, { id: "Q7'", label: "Q7'", x: 560, y: 250 },
      { id: 'Q0', label: 'Q0', x: 560, y: 250 },
      { id: 'GND', label: 'GND', x: 470, y: 265 }, { id: 'VCC', label: 'VCC', x: 470, y: 145 },
      { id: 'DS', label: 'DS', x: 470, y: 160 }, { id: 'OE', label: 'OE', x: 470, y: 175 },
      { id: 'STCP', label: 'STCP', x: 470, y: 190 }, { id: 'SHCP', label: 'SHCP', x: 470, y: 205 },
      { id: 'MR', label: 'MR', x: 470, y: 220 },
    ],
  },
  {
    // Right-hand column: the matrix sits far enough from the breadboard to
    // leave a 110 px vertical wire channel, and the LCD is 90 px below it.
    id: 'matrix', name: 'LED-матрица 8×8 1588BS', short: 'M1', x: 1260, y: 90, w: 150, h: 150,
    pins: [
      { id: 'C1', label: 'Col1', x: 0, y: 0 }, { id: 'C2', label: 'Col2', x: 0, y: 0 },
      { id: 'C3', label: 'Col3', x: 0, y: 0 }, { id: 'C4', label: 'Col4', x: 0, y: 0 },
      { id: 'C5', label: 'Col5', x: 0, y: 0 }, { id: 'C6', label: 'Col6', x: 0, y: 0 },
      { id: 'C7', label: 'Col7', x: 0, y: 0 }, { id: 'C8', label: 'Col8', x: 0, y: 0 },
      { id: 'R1', label: 'Row1', x: 0, y: 0 }, { id: 'R2', label: 'Row2', x: 0, y: 0 },
      { id: 'R3', label: 'Row3', x: 0, y: 0 }, { id: 'R4', label: 'Row4', x: 0, y: 0 },
      { id: 'R5', label: 'Row5', x: 0, y: 0 }, { id: 'R6', label: 'Row6', x: 0, y: 0 },
      { id: 'R7', label: 'Row7', x: 0, y: 0 }, { id: 'R8', label: 'Row8', x: 0, y: 0 },
    ],
  },
  {
    // Mounted on the breadboard: legs in E23 / F23 (see ON_BOARD_HOLES).
    id: 'ldr', name: 'Фоторезистор 5516', short: 'LDR', x: 0, y: 0, w: 0, h: 0,
    pins: [{ id: 'A', label: 'Нога A', x: 0, y: 0 }, { id: 'B', label: 'Нога B', x: 0, y: 0 }],
  },
  {
    // External module, below the breadboard.
    id: 'mic', name: 'Микрофонный датчик', short: 'MIC', x: 560, y: 580, w: 90, h: 40,
    pins: [
      { id: 'VCC', label: 'VCC', x: 560, y: 590 }, { id: 'GND', label: 'GND', x: 560, y: 608 },
      { id: 'AOUT', label: 'AOUT', x: 650, y: 594 }, { id: 'DO', label: 'DO', x: 650, y: 608 },
    ],
  },
  {
    // Mounted on the breadboard: E27 / F28.
    id: 'tilt', name: 'SW-520D (наклон)', short: 'TILT', x: 0, y: 0, w: 0, h: 0,
    pins: [{ id: 'P1', label: 'Контакт 1', x: 0, y: 0 }, { id: 'P2', label: 'Контакт 2', x: 0, y: 0 }],
  },
  {
    // Mounted on the breadboard: F34 / F35 / F36 (one straight line).
    id: 'dht', name: 'DHT11', short: 'DHT', x: 0, y: 0, w: 0, h: 0,
    pins: [
      { id: 'VCC', label: 'VCC', x: 0, y: 0 }, { id: 'DATA', label: 'DATA', x: 0, y: 0 },
      { id: 'GND', label: 'GND', x: 0, y: 0 },
    ],
  },
  {
    id: 'lcd', name: 'LCD1602A + I2C', short: 'LCD', x: 1270, y: 320, w: 180, h: 60,
    pins: [{ id: 'VCC', label: 'VCC', x: 0, y: 0 }, { id: 'GND', label: 'GND', x: 0, y: 0 }, { id: 'SDA', label: 'SDA', x: 0, y: 0 }, { id: 'SCL', label: 'SCL', x: 0, y: 0 }],
  },
  {
    // Mounted on the breadboard: H30 / E33.
    id: 'buzzer', name: 'Зуммер (пассивный)', short: 'BZ', x: 0, y: 0, w: 0, h: 0,
    pins: [{ id: 'PLUS', label: '+', x: 0, y: 0 }, { id: 'MINUS', label: '-', x: 0, y: 0 }],
  },
  {
    // Eight vertical resistors across the central groove, columns 13..20:
    // leg L in the upper half (E), leg R in the lower half (F). Wires from
    // HC595 Q{i} enter the upper strip of the same column, wires to M1 leave
    // from the lower strip.
    id: 'r1k_pool', name: 'Резисторы 1 кОм (×8 столбцов)', short: 'R1k', x: 0, y: 0, w: 0, h: 0,
    pins: Array.from({ length: 8 }, (_, i) => [
      { id: `R${i + 1}L`, label: `R${i + 1} верх`, x: 0, y: 0 },
      { id: `R${i + 1}R`, label: `R${i + 1} низ`, x: 0, y: 0 },
    ]).flat(),
  },
  {
    // Mounted on the breadboard: E30 / F30.
    id: 'r220_buzzer', name: 'Резистор 220 Ом (зуммер)', short: 'R220', x: 0, y: 0, w: 0, h: 0,
    pins: [{ id: 'X', label: 'X', x: 0, y: 0 }, { id: 'Y', label: 'Y', x: 0, y: 0 }],
  },
  {
    // Mounted on the breadboard: H23 / H25 (horizontal leg; X shares the A0 node group with LDR).
    id: 'r10k_ldr', name: 'Резистор 10 кОм (делитель LDR)', short: 'R10k', x: 0, y: 0, w: 0, h: 0,
    pins: [{ id: 'X', label: 'X', x: 0, y: 0 }, { id: 'Y', label: 'Y', x: 0, y: 0 }],
  },
  {
    // Mounted on the breadboard: H35 / E37 (X shares the DATA group with DHT11).
    id: 'r10k_dht', name: 'Резистор 10 кОм (pull-up DHT)', short: 'R10kD', x: 0, y: 0, w: 0, h: 0,
    pins: [{ id: 'X', label: 'X', x: 0, y: 0 }, { id: 'Y', label: 'Y', x: 0, y: 0 }],
  },
];

export const componentById = Object.fromEntries(components.map((c) => [c.id, c]));

export interface LayoutBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Visual bounding box of a component: its body, every pin marker and the
 * short label printed above it. The schematic "fit" button and the layout
 * regression tests use this single definition, so a component can never be
 * measured differently in two places.
 */
export function componentBounds(c: ComponentDef): LayoutBox {
  const pinRadius = 3;
  let minX = c.x;
  let minY = c.y - 14; // label line above the body
  let maxX = c.x + c.w;
  let maxY = c.y + c.h;
  for (const p of c.pins) {
    minX = Math.min(minX, p.x - pinRadius);
    minY = Math.min(minY, p.y - pinRadius);
    maxX = Math.max(maxX, p.x + pinRadius);
    maxY = Math.max(maxY, p.y + pinRadius);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function boxesOverlap(a: LayoutBox, b: LayoutBox, gap = 0): boolean {
  return (
    a.x < b.x + b.w + gap &&
    b.x < a.x + a.w + gap &&
    a.y < b.y + b.h + gap &&
    b.y < a.y + a.h + gap
  );
}

// ---------- Привязка к реальной геометрии Fritzing ----------
// Geometry is generated by scripts/extract-connectors.mjs. Coordinates are in
// the SVG viewBox coordinate system with every nested SVG transform applied.
// Placement below mirrors <image preserveAspectRatio="xMidYMid meet"> exactly.
interface ConnectorPoint {
  id: string;
  cx: number;
  cy: number;
}

interface ConnectorGeometryFile {
  viewBox: { x: number; y: number; w: number; h: number };
  connectors: {
    number: number;
    kind?: string;
    id: string;
    cx: number;
    cy: number;
    name: string | null;
    pin?: ConnectorPoint | null;
    terminal?: ConnectorPoint | null;
  }[];
}

const geometryFiles = connectorGeometry as Record<string, ConnectorGeometryFile>;

export interface ImageBox { x: number; y: number; w: number; h: number }

/** The exact rectangle used to render the Arduino SVG in Schematic.tsx. */
export const arduinoImageBox: ImageBox = { x: 30, y: 50, w: 290, h: 210 };

/**
 * Build the local-SVG -> world transform for an <image> rendered with
 * preserveAspectRatio="xMidYMid meet" (the only mode used by the schematic).
 */
export function imageGeometry(file: string, box: ImageBox) {
  const geometry = geometryFiles[file];
  if (!geometry) throw new Error(`no connector geometry for ${file}`);
  const vb = geometry.viewBox;
  const scale = Math.min(box.w / vb.w, box.h / vb.h);
  const renderedW = vb.w * scale;
  const renderedH = vb.h * scale;
  const offsetX = box.x + (box.w - renderedW) / 2 - vb.x * scale;
  const offsetY = box.y + (box.h - renderedH) / 2 - vb.y * scale;
  return {
    file,
    box,
    viewBox: vb,
    scale,
    offsetX,
    offsetY,
    connectors: geometry.connectors,
    toWorld: (cx: number, cy: number) => ({ x: offsetX + cx * scale, y: offsetY + cy * scale }),
  };
}

// ---------- Breadboard hole model ----------
// Generated by scripts/extract-breadboard.mjs directly from breadboard.svg.
// The artwork yields 830 real socket groups: 630 main (63 columns × 2 zones ×
// 5 rows) and 200 rail sockets (4 rows × 50). This matches the active board.

export type BreadboardZone = 'main-top' | 'main-bottom' | 'rail-top' | 'rail-bottom';

export interface BreadboardHole {
  id: string;
  groupId: string;
  name: string;
  zone: BreadboardZone;
  row: string;
  /** Column id exactly as printed in the SVG (98, 99, 1..62 for main rows). */
  column: number;
  railSide: 'outer' | 'inner' | null;
  bus: string | null;
  local: { x: number; y: number };
  world: { x: number; y: number };
  /** Ordinal within the zone, useful for iteration and tests. */
  columnIndex: number;
  rowIndex: number;
}

interface RawBreadboardModel {
  source: string;
  fzp: string;
  viewBox: { x: number; y: number; w: number; h: number };
  placement: ImageBox;
  transform: { scale: number; offsetX: number; offsetY: number };
  board: {
    local: ImageBox;
    world: ImageBox;
  };
  summary: {
    totalHoles: number;
    mainHoles: number;
    railHoles: number;
    mainRows: { count: number; letters: string[] };
    mainColumns: { min: number; max: number; count: number; pitch: number; pitchDeviation: number };
    mainRowPitch: { min: number; max: number; count: number; pitch: number; pitchDeviation: number };
    localPitch: number;
    worldPitch: number;
    gridExtent: { local: { left: number; right: number; top: number; bottom: number }; world: { left: number; right: number; top: number; bottom: number } };
    centralGap: {
      topRow: string;
      bottomRow: string;
      localTopY: number;
      localBottomY: number;
      localHeight: number;
      worldTopY: number;
      worldBottomY: number;
      worldHeight: number;
    };
    railRows: Record<string, {
      y: number;
      worldY: number;
      count: number;
      x: { min: number; max: number; count: number; pitch: number; pitchDeviation: number };
      segments: { bus: string; from: string; to: string; count: number }[];
    }>;
  };
  holes: Omit<BreadboardHole, 'world'>[];
}

export const breadboardModel = breadboardGeometryJson as RawBreadboardModel;

/** The exact rectangle used to render breadboard.svg in Schematic.tsx. */
export const breadboardImageBox: ImageBox = { ...breadboardModel.placement };

/** The single local-SVG -> world transform shared with the drawing code. */
export const breadboardGeometry = imageGeometry('breadboard.svg', breadboardImageBox);

export const breadboardHoles: BreadboardHole[] = breadboardModel.holes.map((hole) => ({
  ...hole,
  zone: hole.zone as BreadboardZone,
  railSide: (hole.railSide as 'outer' | 'inner' | null) ?? null,
  world: breadboardGeometry.toWorld(hole.local.x, hole.local.y),
}));

export const breadboardHoleById: Record<string, BreadboardHole> = Object.fromEntries(
  breadboardHoles.map((hole) => [hole.id, hole])
);

export const breadboardSummary = breadboardModel.summary;

// The breadboard component exposes exactly the real rail sockets the circuit
// uses as its pins. Red rails (+5 V) are rows X (top inner) and Z (bottom
// outer); blue rails (GND) are W (top outer) and Y (bottom inner).
const breadboardComponent = componentById['breadboard'];
const railRowLabel = (row: string) =>
  `${row === 'W' || row === 'X' ? 'верхн.' : 'нижн.'} ${RAIL_PLUS_ROWS.includes(row as 'W' | 'Y') ? '+' : '−'}`;
breadboardComponent.pins = RAIL_HOLE_PINS.map((id) => {
  const hole = breadboardHoleById[id];
  if (!hole) throw new Error(`rail hole ${id} not found`);
  return { id, label: `${railRowLabel(hole.row)} ${id}`, x: hole.world.x, y: hole.world.y };
});

export function nearestBreadboardHole(
  point: { x: number; y: number },
  maxDistance = 0.05
): { hole: BreadboardHole; distance: number } | null {
  let best: { hole: BreadboardHole; distance: number } | null = null;
  for (const hole of breadboardHoles) {
    const distance = Math.hypot(hole.world.x - point.x, hole.world.y - point.y);
    if (!best || distance < best.distance) best = { hole, distance };
  }
  return best && best.distance <= maxDistance ? best : null;
}

/** Arduino logical pin -> Fritzing connector number + expected FZP name. */
export const arduinoPinConnectors: Record<string, { number: number; fzpName: string }> = {
  D0: { number: 61, fzpName: 'D0/RX' },
  D1: { number: 62, fzpName: 'D1/TX' },
  D2: { number: 63, fzpName: 'D2' },
  D3: { number: 64, fzpName: 'D3 PWM' },
  D4: { number: 65, fzpName: 'D4' },
  D5: { number: 66, fzpName: 'D5 PWM' },
  D6: { number: 67, fzpName: 'D6 PWM' },
  D7: { number: 68, fzpName: 'D7' },
  D8: { number: 51, fzpName: 'D8' },
  D9: { number: 52, fzpName: 'D9 PWM' },
  D10: { number: 53, fzpName: 'D10 PWM/SS' },
  D11: { number: 54, fzpName: 'D11 PWM/MOSI' },
  D12: { number: 55, fzpName: 'D12/MISO' },
  D13: { number: 56, fzpName: 'D13/SCK' },
  A0: { number: 0, fzpName: 'A0' },
  A1: { number: 1, fzpName: 'A1' },
  A2: { number: 2, fzpName: 'A2' },
  A3: { number: 3, fzpName: 'A3' },
  // A4/A5 on the analog header (connector4/5). The duplicate SDA/SCL pins
  // near AREF are connector59/60 and are electrically the same nets.
  A4: { number: 4, fzpName: 'A4/SDA' },
  A5: { number: 5, fzpName: 'A5/SCL' },
  // Power header on the analog side: IOREF, RESET, 3V3, 5V, GND, GND, VIN.
  '5V': { number: 87, fzpName: '5V' },
  GND: { number: 88, fzpName: 'GND' },
};

const arduinoGeometry = imageGeometry('arduino_uno.svg', arduinoImageBox);

for (const pin of arduinoPins) {
  const mapping = arduinoPinConnectors[pin.id];
  if (!mapping) throw new Error(`no Fritzing connector mapping for Arduino pin ${pin.id}`);
  const connector = arduinoGeometry.connectors.find((c) => c.number === mapping.number);
  if (!connector) throw new Error(`Fritzing connector ${mapping.number} not found for Arduino pin ${pin.id}`);
  const world = arduinoGeometry.toWorld(connector.cx, connector.cy);
  pin.x = world.x;
  pin.y = world.y;
  pin.connector = connector.id;
}

// 74HC595 names come from 74HC595.fzp; coordinates from 74HC595_bb.svg.
// The physical part is inserted across the central gap: the lower terminal row
// sits on row F and the upper terminal row on row E, three 7.2-unit pitches
// apart (the SVG terminal rows are 21.6005 apart; the 0.0005 difference is
// below a thousandth of a breadboard hole diameter).
const HC595_NAME_TO_PIN: Record<string, string> = {
  Q1: 'Q1', Q2: 'Q2', Q3: 'Q3', Q4: 'Q4', Q5: 'Q5', Q6: 'Q6', Q7: 'Q7', Q0: 'Q0',
  GND: 'GND', VCC: 'VCC', DS: 'DS', OE: 'OE', ST_CP: 'STCP', SH_CP: 'SHCP', MR: 'MR',
  "Q7'": "Q7'",
};

/** Physical pin -> breadboard hole, derived from the SVG artwork. */
export const HC595_EXPECTED_HOLES: Record<string, string> = {
  Q1: 'F4', Q2: 'F5', Q3: 'F6', Q4: 'F7', Q5: 'F8', Q6: 'F9', Q7: 'F10', GND: 'F11',
  "Q7'": 'E11', MR: 'E10', SHCP: 'E9', STCP: 'E8', OE: 'E7', DS: 'E6', Q0: 'E5', VCC: 'E4',
};

/** Maximum world-space distance accepted between a pin and a hole centre. */
export const HC595_PIN_HOLE_TOLERANCE = 0.02;

const hc595 = componentById['hc595'];
const hc595File = '74HC595_bb.svg';
const hc595SourceGeometry = geometryFiles[hc595File];
const hc595Scale = breadboardGeometry.scale;
const hc595Reference = hc595SourceGeometry.connectors.find((c) => c.name === 'Q1');
if (!hc595Reference) throw new Error('74HC595 reference connector Q1 not found');
const hc595ReferenceHole = breadboardHoleById[HC595_EXPECTED_HOLES.Q1];
if (!hc595ReferenceHole) throw new Error('reference breadboard hole F4 not found');

/**
 * Place the 74HC595 so its pin 1 terminal centre coincides with hole F4.
 * The box has exactly the SVG viewBox aspect ratio, so preserveAspectRatio
 * introduces no extra offset and imageGeometry reproduces this placement.
 */
export const hc595ImageBox: ImageBox = {
  x: hc595ReferenceHole.world.x - (hc595Reference.cx - hc595SourceGeometry.viewBox.x) * hc595Scale,
  y: hc595ReferenceHole.world.y - (hc595Reference.cy - hc595SourceGeometry.viewBox.y) * hc595Scale,
  w: hc595SourceGeometry.viewBox.w * hc595Scale,
  h: hc595SourceGeometry.viewBox.h * hc595Scale,
};
Object.assign(hc595, hc595ImageBox);

const hc595Geometry = imageGeometry(hc595File, hc595ImageBox);
const hc595PinHole = new Map<string, string>();
for (const pin of hc595.pins) {
  const name = Object.entries(HC595_NAME_TO_PIN).find(([, v]) => v === pin.id)?.[0];
  const connector = hc595Geometry.connectors.find((g) => g.name === name);
  if (!connector) throw new Error(`74HC595 connector missing for ${pin.id}`);
  const world = hc595Geometry.toWorld(connector.cx, connector.cy);
  pin.x = world.x;
  pin.y = world.y;
  pin.connector = connector.id;

  const expectedHoleId = HC595_EXPECTED_HOLES[pin.id];
  if (!expectedHoleId) throw new Error(`no expected breadboard hole for 74HC595 pin ${pin.id}`);
  const hole = breadboardHoleById[expectedHoleId];
  if (!hole) throw new Error(`breadboard hole ${expectedHoleId} not found`);
  const distance = Math.hypot(pin.x - hole.world.x, pin.y - hole.world.y);
  if (distance > HC595_PIN_HOLE_TOLERANCE) {
    throw new Error(
      `74HC595 pin ${pin.id} misses hole ${expectedHoleId} by ${distance.toFixed(4)} world units`
    );
  }
  hc595PinHole.set(pin.id, expectedHoleId);
}

export const hc595PinHoles: Record<string, string> = Object.fromEntries(hc595PinHole);

/**
 * Bind every on-board component pin to its real breadboard socket and give the
 * component a small render box around those pins. Fail fast if a hole is
 * missing, so a typo in ON_BOARD_HOLES can never silently shift a part.
 */
export const onBoardPinHoles: Record<string, Record<string, string>> = {};
for (const [compId, pinHoles] of Object.entries(ON_BOARD_HOLES)) {
  const comp = componentById[compId];
  if (!comp) throw new Error(`on-board component ${compId} not defined`);
  const record: Record<string, string> = {};
  for (const pin of comp.pins) {
    const holeId = pinHoles[pin.id];
    if (!holeId) throw new Error(`no breadboard hole configured for ${compId}.${pin.id}`);
    const hole = breadboardHoleById[holeId];
    if (!hole) throw new Error(`breadboard hole ${holeId} not found`);
    pin.x = hole.world.x;
    pin.y = hole.world.y;
    pin.connector = holeId;
    record[pin.id] = holeId;
  }
  onBoardPinHoles[compId] = record;
  const xs = comp.pins.map((p) => p.x);
  const ys = comp.pins.map((p) => p.y);
  const pad = 4;
  comp.x = Math.min(...xs) - pad;
  comp.y = Math.min(...ys) - pad;
  comp.w = Math.max(...xs) - comp.x + pad;
  comp.h = Math.max(...ys) - comp.y + pad;
}

function pinCoord(componentId: string, pinId: string): { x: number; y: number } {
  if (componentId === 'arduino') {
    const p = arduinoPinById[pinId];
    return { x: p.x, y: p.y };
  }
  const c = componentById[componentId];
  const p = c.pins.find((pp) => pp.id === pinId);
  if (!p) throw new Error(`pin not found ${componentId}.${pinId}`);
  return { x: p.x, y: p.y };
}

// ---------- Прямое управление анодными строками ----------
// 8 анодов матрицы подключены напрямую к D2–D7, A2, A3. Дешифратор и PNP-ключи
// не нужны: прошивка держит в каждом слоте не более 6 светодиодов строки.
export const MATRIX_ROW_PINS = ['D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'A2', 'A3'] as const;

// Buzzer protection: 220 Ohm in series with D11 limits the pin current.
export const BUZZER_RESISTOR_OHM = 220;
export const BUZZER_RESISTOR_LABEL = '220 Ом';

/**
 * Signal-group colour code. Rows use a green ramp and columns a blue/indigo
 * ramp, so the 16 matrix wires stay distinguishable even where bundles run
 * parallel. Power, ground and the peripheral groups keep their own hue.
 */
export const WIRE_COLORS = {
  power5v: '#dc2626',
  ground: '#111827',
  hc595: '#0e7490',
  i2c: '#a21caf',
  analog: '#ca8a04',
  mic: '#ea580c',
  tilt: '#15803d',
  dht: '#db2777',
  sensor: '#7c3aed',
  buzzer: '#d97706',
} as const;

export const ROW_WIRE_COLORS = [
  '#14532d', '#166534', '#15803d', '#16a34a',
  '#22c55e', '#4d7c0f', '#65a30d', '#84cc16',
] as const;

export const COLUMN_WIRE_COLORS = [
  '#312e81', '#3730a3', '#4338ca', '#4f46e5',
  '#6366f1', '#2563eb', '#1d4ed8', '#0284c7',
] as const;

// Row control is generated from one source of truth: row n -> R n on the matrix.
const rowDriverConnections: Connection[] = MATRIX_ROW_PINS.map((pin, i) => ({
  id: `ROW${i + 1}_ANODE`,
  from: { component: 'arduino', pin },
  to: { component: 'matrix', pin: `R${i + 1}` },
  color: ROW_WIRE_COLORS[i],
  purpose: `Прямое управление анодной строкой ${i + 1} (R${i + 1})`,
}));

export const connections: Connection[] = [
  // Power: Arduino feeds the bottom rails (bot+ = Y red, bot- = Z blue);
  // short jumpers bridge them to the top rails (top+ = W red, top- = X blue).
  { id: 'PWR_5V_RAIL', from: { component: 'arduino', pin: '5V' }, to: { component: 'breadboard', pin: 'Y3' }, color: WIRE_COLORS.power5v, purpose: 'Питание +5 В на шину макетной платы' },
  { id: 'PWR_GND_RAIL', from: { component: 'arduino', pin: 'GND' }, to: { component: 'breadboard', pin: 'Z3' }, color: WIRE_COLORS.ground, purpose: 'Общая земля на шину макетной платы' },
  // Jumpers start from Y5/Z5, NOT from Y3/Z3: the Arduino power wires already
  // occupy Y3/Z3 and one physical hole takes only one plug.
  { id: 'JUMPER_PLUS_TOP', from: { component: 'breadboard', pin: 'Y5' }, to: { component: 'breadboard', pin: 'W5' }, color: WIRE_COLORS.power5v, purpose: 'Перемычка: нижняя красная шина (bot+, y5) на верхнюю красную (top+, w5)' },
  { id: 'JUMPER_GND_TOP', from: { component: 'breadboard', pin: 'Z5' }, to: { component: 'breadboard', pin: 'X5' }, color: WIRE_COLORS.ground, purpose: 'Перемычка: нижняя синяя шина (bot−, z5) на верхнюю синюю (top−, x5)' },

  // HC595 control
  { id: 'HC_DS', from: { component: 'arduino', pin: 'D8' }, to: { component: 'hc595', pin: 'DS' }, color: WIRE_COLORS.hc595, purpose: 'Данные для сдвигового регистра' },
  { id: 'HC_SHCP', from: { component: 'arduino', pin: 'D9' }, to: { component: 'hc595', pin: 'SHCP' }, color: WIRE_COLORS.hc595, purpose: 'Тактирование сдвигового регистра' },
  { id: 'HC_STCP', from: { component: 'arduino', pin: 'D10' }, to: { component: 'hc595', pin: 'STCP' }, color: WIRE_COLORS.hc595, purpose: 'Защёлка выходов сдвигового регистра' },
  // HC595 power by short jumpers into the rails at its own columns.
  { id: 'HC_VCC', from: { component: 'hc595', pin: 'VCC' }, to: { component: 'breadboard', pin: 'W4' }, color: WIRE_COLORS.power5v, purpose: 'Питание SN74HC595N — перемычка на верхн. + (w4)' },
  { id: 'HC_GND', from: { component: 'hc595', pin: 'GND' }, to: { component: 'breadboard', pin: 'Z11' }, color: WIRE_COLORS.ground, purpose: 'Земля SN74HC595N — перемычка на нижн. − (z11)' },
  { id: 'HC_OE', from: { component: 'hc595', pin: 'OE' }, to: { component: 'breadboard', pin: 'X7' }, color: WIRE_COLORS.ground, purpose: 'Разрешение выходов (активный низкий) — на верхн. − (x7)' },
  { id: 'HC_MR', from: { component: 'hc595', pin: 'MR' }, to: { component: 'breadboard', pin: 'W10' }, color: WIRE_COLORS.power5v, purpose: 'Сброс неактивен — на верхн. + (w10)' },

  // 8 анодных строк: прямое управление с D2–D7, A2, A3 (без дешифратора и ключей).
  ...rowDriverConnections,

  // HC595 -> matrix columns through 1k
  { id: 'HC_Q0_C1', from: { component: 'hc595', pin: 'Q0' }, to: { component: 'matrix', pin: 'C1' }, color: COLUMN_WIRE_COLORS[0], purpose: 'Столбец 1 матрицы', resistor: '1 кОм' },
  { id: 'HC_Q1_C2', from: { component: 'hc595', pin: 'Q1' }, to: { component: 'matrix', pin: 'C2' }, color: COLUMN_WIRE_COLORS[1], purpose: 'Столбец 2 матрицы', resistor: '1 кОм' },
  { id: 'HC_Q2_C3', from: { component: 'hc595', pin: 'Q2' }, to: { component: 'matrix', pin: 'C3' }, color: COLUMN_WIRE_COLORS[2], purpose: 'Столбец 3 матрицы', resistor: '1 кОм' },
  { id: 'HC_Q3_C4', from: { component: 'hc595', pin: 'Q3' }, to: { component: 'matrix', pin: 'C4' }, color: COLUMN_WIRE_COLORS[3], purpose: 'Столбец 4 матрицы', resistor: '1 кОм' },
  { id: 'HC_Q4_C5', from: { component: 'hc595', pin: 'Q4' }, to: { component: 'matrix', pin: 'C5' }, color: COLUMN_WIRE_COLORS[4], purpose: 'Столбец 5 матрицы', resistor: '1 кОм' },
  { id: 'HC_Q5_C6', from: { component: 'hc595', pin: 'Q5' }, to: { component: 'matrix', pin: 'C6' }, color: COLUMN_WIRE_COLORS[5], purpose: 'Столбец 6 матрицы', resistor: '1 кОм' },
  { id: 'HC_Q6_C7', from: { component: 'hc595', pin: 'Q6' }, to: { component: 'matrix', pin: 'C7' }, color: COLUMN_WIRE_COLORS[6], purpose: 'Столбец 7 матрицы', resistor: '1 кОм' },
  { id: 'HC_Q7_C8', from: { component: 'hc595', pin: 'Q7' }, to: { component: 'matrix', pin: 'C8' }, color: COLUMN_WIRE_COLORS[7], purpose: 'Столбец 8 матрицы', resistor: '1 кОм' },

  // LDR divider: top + rail -> LDR -> A0 node -> 10 kOhm -> top - rail.
  { id: 'LDR_VCC', from: { component: 'breadboard', pin: 'W23' }, to: { component: 'ldr', pin: 'A' }, color: WIRE_COLORS.power5v, purpose: 'Питание фоторезистора от верхн. + (w23)' },
  { id: 'LDR_A0', from: { component: 'ldr', pin: 'B' }, to: { component: 'arduino', pin: 'A0' }, color: WIRE_COLORS.analog, purpose: 'Аналоговый сигнал освещённости (узел f23..j23 → A0)' },
  { id: 'LDR_R10K', from: { component: 'arduino', pin: 'A0' }, to: { component: 'r10k_ldr', pin: 'X' }, color: WIRE_COLORS.analog, purpose: 'Узел делителя к резистору 10 кОм (h23)', resistor: '10 кОм' },
  { id: 'LDR_GND', from: { component: 'r10k_ldr', pin: 'Y' }, to: { component: 'breadboard', pin: 'X25' }, color: WIRE_COLORS.ground, purpose: 'Нижнее плечо делителя на верхн. − (x25, та же колонка 25)' },

  // Mic (external module below the board, fed from the bottom rails)
  { id: 'MIC_VCC', from: { component: 'mic', pin: 'VCC' }, to: { component: 'breadboard', pin: 'Y40' }, color: WIRE_COLORS.power5v, purpose: 'Питание микрофонного датчика — нижн. + (y40)' },
  { id: 'MIC_GND', from: { component: 'mic', pin: 'GND' }, to: { component: 'breadboard', pin: 'Z41' }, color: WIRE_COLORS.ground, purpose: 'Земля микрофонного датчика — нижн. − (z41)' },
  { id: 'MIC_AOUT', from: { component: 'mic', pin: 'AOUT' }, to: { component: 'arduino', pin: 'A1' }, color: WIRE_COLORS.mic, purpose: 'Аналоговый сигнал звука' },
  { id: 'MIC_DO', from: { component: 'mic', pin: 'DO' }, to: { component: 'arduino', pin: 'D4' }, color: WIRE_COLORS.mic, purpose: 'Цифровой сигнал звука (DO), контакт e27 → D4' },

  // Tilt (bare switch on the board)
  { id: 'TILT_D13', from: { component: 'tilt', pin: 'P1' }, to: { component: 'arduino', pin: 'D13' }, color: WIRE_COLORS.tilt, purpose: 'Сигнал наклона (INPUT_PULLUP), контакт e27 → D13' },
  { id: 'TILT_GND', from: { component: 'tilt', pin: 'P2' }, to: { component: 'breadboard', pin: 'Z28' }, color: WIRE_COLORS.ground, purpose: 'Земля контакта наклона — нижн. − (z28)' },

  // DHT11 on the board: VCC/DATA/GND in neighbouring columns.
  { id: 'DHT_VCC', from: { component: 'breadboard', pin: 'W34' }, to: { component: 'dht', pin: 'VCC' }, color: WIRE_COLORS.power5v, purpose: 'Питание DHT11 от верхн. + (w34)' },
  { id: 'DHT_GND', from: { component: 'dht', pin: 'GND' }, to: { component: 'breadboard', pin: 'X36' }, color: WIRE_COLORS.ground, purpose: 'Земля DHT11 — верхн. − (x36)' },
  { id: 'DHT_DATA', from: { component: 'dht', pin: 'DATA' }, to: { component: 'arduino', pin: 'D12' }, color: WIRE_COLORS.dht, purpose: 'Данные DHT11, контакт f35 → D12' },
  { id: 'DHT_PULLUP', from: { component: 'dht', pin: 'DATA' }, to: { component: 'r10k_dht', pin: 'X' }, color: WIRE_COLORS.dht, purpose: 'Pull-up 10 кОм для DHT11 (h35 — тот же узел, что f35)', resistor: '10 кОм' },
  { id: 'DHT_PULLUP_VCC', from: { component: 'r10k_dht', pin: 'Y' }, to: { component: 'breadboard', pin: 'W37' }, color: WIRE_COLORS.power5v, purpose: 'Питание pull-up DHT11 — верхн. + (w37)' },

  // LCD I2C (external, right of the board, fed from the bottom rails)
  { id: 'LCD_VCC', from: { component: 'lcd', pin: 'VCC' }, to: { component: 'breadboard', pin: 'Y45' }, color: WIRE_COLORS.power5v, purpose: 'Питание LCD1602A — нижн. + (y45)' },
  { id: 'LCD_GND', from: { component: 'lcd', pin: 'GND' }, to: { component: 'breadboard', pin: 'Z46' }, color: WIRE_COLORS.ground, purpose: 'Земля LCD1602A — нижн. − (z46)' },
  { id: 'LCD_SDA', from: { component: 'lcd', pin: 'SDA' }, to: { component: 'arduino', pin: 'A4' }, color: WIRE_COLORS.i2c, purpose: 'I2C SDA' },
  { id: 'LCD_SCL', from: { component: 'lcd', pin: 'SCL' }, to: { component: 'arduino', pin: 'A5' }, color: WIRE_COLORS.i2c, purpose: 'I2C SCL' },

  // Buzzer: D11 -> 220 Ohm -> buzzer(+), buzzer(-) -> top - rail.
  { id: 'BZ_D11_R220', from: { component: 'arduino', pin: 'D11' }, to: { component: 'r220_buzzer', pin: 'X' }, color: WIRE_COLORS.buzzer, purpose: 'Сигнал зуммера через токоограничивающий резистор (e30)', resistor: BUZZER_RESISTOR_LABEL },
  { id: 'BZ_R220_PLUS', from: { component: 'r220_buzzer', pin: 'Y' }, to: { component: 'buzzer', pin: 'PLUS' }, color: WIRE_COLORS.buzzer, purpose: 'Второй вывод резистора 220 Ом → плюс зуммера (узел f30..j30, h30)' },
  { id: 'BZ_MINUS', from: { component: 'buzzer', pin: 'MINUS' }, to: { component: 'breadboard', pin: 'X33' }, color: WIRE_COLORS.ground, purpose: 'Земля зуммера — верхн. − (x33)' },
];

// ---------- Wire routes: dedicated orthogonal lanes ----------
// The routes are generated after every connector (including the matrix and
// LCD) is bound to its real SVG coordinate. Each parallel bundle gets its own
// lane and every neighbouring lane is at least WIRE_LANE_SPACING apart.

/** Horizontal lanes above the breadboard used by the 8 direct row drivers. */
const ROW_LANE_Y0 = -6;
/** Rows use the outer channel between the board and the matrix, right to left. */
const ROW_CHANNEL_X0 = 1256;
/** Fan-in bands immediately above / below the matrix (outside its body). */
const TOP_FAN_Y0 = 44;
const BOTTOM_FAN_Y0 = 246;
/** Escape lanes in the narrow channel between Arduino and the breadboard. */
const LEFT_ESCAPE_X0 = 326;
/**
 * HC595→M1 column wires: Q{i} drops into its own lane in the lower half of
 * the board (below the chip body), runs right to its resistor column 13+i,
 * goes up through the resistor legs E→F, then straight down below the board
 * and right to its own channel lane (1154..1196) that rises to the matrix.
 */
const COL_LANE_Y0 = 270;
const colLaneY = (i: number) => COL_LANE_Y0 - i * 5.5;
/** Parallel lanes below the board carrying the column wires to the channel. */
const COL_OUT_Y0 = 386;
const colOutY = (i: number) => COL_OUT_Y0 - i * WIRE_LANE_SPACING;
/** Channel lanes between the board (right edge 1137) and the row channel. */
const colChannelX = (i: number) => 1196 - i * WIRE_LANE_SPACING;
/**
 * Bottom corridor for the power/sensor bus: below the column lanes
 * (end y=386) and above the external modules (mic starts y=580).
 */
const BUS_Y0 = 420;
const busY = (index: number) => BUS_Y0 + index * WIRE_LANE_SPACING;

export const wireRoutes: WireRoute[] = [];

function addRoute(
  connectionId: string,
  points: { x: number; y: number }[],
  bundle: WireBundle,
  lane?: number,
) {
  // Collapse duplicate consecutive points so every segment is a real line.
  const clean: { x: number; y: number }[] = [];
  for (const p of points) {
    const last = clean[clean.length - 1];
    if (!last || Math.abs(last.x - p.x) > 1e-9 || Math.abs(last.y - p.y) > 1e-9) {
      clean.push({ x: p.x, y: p.y });
    }
  }
  wireRoutes.push({ connectionId, points: clean, bundle, lane });
}

function buildWireRoutes() {
  wireRoutes.length = 0;

  const topFan = new Map<string, number>();
  const bottomFan = new Map<string, number>();
  const matrixLinks = connections
    .filter(
      (c) =>
        c.to.component === 'matrix' &&
        (c.from.component === 'arduino' || c.from.component === 'hc595'),
    )
    .map((c) => ({ id: c.id, target: pinCoord('matrix', c.to.pin) }));
  const topTargets = matrixLinks
    .filter((entry) => entry.target.y < 150)
    .sort((a, b) => a.target.x - b.target.x);
  const bottomTargets = matrixLinks
    .filter((entry) => entry.target.y >= 150)
    .sort((a, b) => a.target.x - b.target.x);
  // Fan levels nest outwards: the leftmost pin gets the lowest lane, so its
  // short drop never crosses the track of a pin further right.
  topTargets.forEach((entry, index) =>
    topFan.set(entry.id, TOP_FAN_Y0 + (topTargets.length - 1 - index) * WIRE_LANE_SPACING),
  );
  bottomTargets.forEach((entry, index) =>
    bottomFan.set(entry.id, BOTTOM_FAN_Y0 + index * WIRE_LANE_SPACING),
  );

  // Rows: Arduino D2..D7 / A2 / A3 -> matrix R1..R8. The horizontal bundle is
  // above the board; the vertical bundle is in the channel left of the matrix.
  const rowLanes = new Map<string, { laneY: number; channelX: number }>();
  MATRIX_ROW_PINS.map((_, index) => ({
    id: `ROW${index + 1}_ANODE`,
    target: pinCoord('matrix', `R${index + 1}`),
  }))
    .sort((a, b) => b.target.x - a.target.x)
    .forEach((entry, lane) =>
      rowLanes.set(entry.id, {
        laneY: ROW_LANE_Y0 + lane * WIRE_LANE_SPACING,
        channelX: ROW_CHANNEL_X0 - lane * WIRE_LANE_SPACING,
      }),
    );

  MATRIX_ROW_PINS.forEach((pinId, index) => {
    const connectionId = `ROW${index + 1}_ANODE`;
    const source = pinCoord('arduino', pinId);
    const target = pinCoord('matrix', `R${index + 1}`);
    const { laneY, channelX } = rowLanes.get(connectionId)!;
    const fanY = topFan.get(connectionId) ?? bottomFan.get(connectionId)!;
    const points: { x: number; y: number }[] = [source];
    if (source.y > 100) {
      // A2/A3 live on the lower Arduino header: drop clear of the pin row,
      // then escape through the left channel before joining the upper lane.
      const escapeX = LEFT_ESCAPE_X0 + (index - 6) * WIRE_LANE_SPACING;
      const approachY = source.y + (index - 5) * 3;
      points.push({ x: source.x, y: approachY }, { x: escapeX, y: approachY },
        { x: escapeX, y: laneY });
    } else {
      points.push({ x: source.x, y: laneY });
    }
    points.push({ x: channelX, y: laneY }, { x: channelX, y: fanY },
      { x: target.x, y: fanY }, target);
    addRoute(connectionId, points, 'matrix-row', laneY);
  });

  // Columns: HC595 Q0..Q7 -> matrix C1..C8 through the 1 kOhm resistors
  // standing on columns 13..20. Each wire drops from its Q pin into its own
  // lane in the lower half of the board, runs to its resistor column, goes up
  // through the resistor (leg L in row E, leg R in row F), then straight down
  // below the board and across to its own channel lane towards the matrix.
  for (let index = 0; index < 8; index += 1) {
    const connectionId = `HC_Q${index}_C${index + 1}`;
    const source = pinCoord('hc595', `Q${index}`);
    const target = pinCoord('matrix', `C${index + 1}`);
    const leadL = pinCoord('r1k_pool', `R${index + 1}L`);
    const leadR = pinCoord('r1k_pool', `R${index + 1}R`);
    const laneY = colLaneY(index);
    const outY = colOutY(index);
    const channelX = colChannelX(index);
    const fanY = topFan.get(connectionId) ?? bottomFan.get(connectionId)!;
    const points: { x: number; y: number }[] = [
      source,
      { x: source.x, y: laneY },
      { x: leadL.x, y: laneY },
      leadL,
      leadR,
      { x: leadL.x, y: outY },
      { x: channelX, y: outY },
      { x: channelX, y: fanY },
      { x: target.x, y: fanY },
      target,
    ];
    addRoute(connectionId, points, 'matrix-col', outY);
  }

  const fiveVolt = pinCoord('arduino', '5V');
  const ground = pinCoord('arduino', 'GND');
  const railPin = (id: string) => pinCoord('breadboard', id);
  const hcPin = (id: string) => pinCoord('hc595', id);

  // ---- Power entry and rail jumpers --------------------------------------
  // Arduino 5V/GND feed the bottom rails (Y3/Z3 at the left end); two jumpers
  // bridge the bottom rails to the top rails around the left edge of the board.
  addRoute(
    'PWR_5V_RAIL',
    [fiveVolt, { x: fiveVolt.x, y: 268 }, { x: 370, y: 268 },
      { x: 370, y: railPin('Y3').y }, railPin('Y3')],
    'power',
    268,
  );
  addRoute(
    'PWR_GND_RAIL',
    [ground, { x: ground.x, y: 276 }, { x: 376, y: 276 },
      { x: 376, y: railPin('Z3').y }, railPin('Z3')],
    'power',
    276,
  );
  // Jumpers leave from Y5/Z5 (Y3/Z3 already carry the Arduino power wires).
  addRoute(
    'JUMPER_PLUS_TOP',
    [railPin('Y5'), { x: railPin('Y5').x, y: 344 }, { x: 410, y: 344 },
      { x: 410, y: railPin('W5').y }, railPin('W5')],
    'power',
    344,
  );
  addRoute(
    'JUMPER_GND_TOP',
    [railPin('Z5'), { x: railPin('Z5').x, y: 338 }, { x: 404, y: 338 },
      { x: 404, y: railPin('X5').y }, railPin('X5')],
    'power',
    338,
  );

  // ---- 74HC595 power: short jumpers from its pins into the rails ---------
  addRoute('HC_VCC', [hcPin('VCC'), railPin('W4')], 'power');
  addRoute('HC_MR', [hcPin('MR'), railPin('W10')], 'power');
  addRoute('HC_OE', [hcPin('OE'), railPin('X7')], 'power');
  addRoute('HC_GND', [hcPin('GND'), railPin('Z11')], 'power');

  // ---- Arduino -> on-board parts through the bottom bus corridor ----------
  // Digital pins (top edge, y=61.6) drop straight down to their bus lane;
  // analog/power pins (bottom edge) first step to y=260 and escape right.
  // Builds a route from an Arduino pin through the bottom bus corridor to a
  // target pin. When the Arduino pin is the connection's *to* endpoint the
  // point list is reversed so the route starts exactly at the "from" pin.
  const arduinoTo = (
    pinId: string,
    laneY: number,
    escapeX: number,
    target: { x: number; y: number },
    id: string,
    bundle: WireBundle,
    toArduino = false,
  ) => {
    const src = pinCoord('arduino', pinId);
    const points: { x: number; y: number }[] = [src];
    if (src.y > 100) {
      points.push({ x: src.x, y: 260 }, { x: escapeX, y: 260 }, { x: escapeX, y: laneY });
    } else {
      points.push({ x: src.x, y: laneY });
    }
    points.push({ x: target.x, y: laneY }, target);
    addRoute(id, toArduino ? [...points].reverse() : points, bundle, laneY);
  };

  arduinoTo('D8', busY(0), 0, hcPin('DS'), 'HC_DS', 'hc595');
  arduinoTo('D9', busY(1), 0, hcPin('SHCP'), 'HC_SHCP', 'hc595');
  arduinoTo('D10', busY(2), 0, hcPin('STCP'), 'HC_STCP', 'hc595');
  arduinoTo('D11', busY(3), 0, pinCoord('r220_buzzer', 'X'), 'BZ_D11_R220', 'buzzer');
  arduinoTo('D12', busY(4), 0, pinCoord('dht', 'DATA'), 'DHT_DATA', 'sensor', true);
  arduinoTo('D13', busY(5), 0, pinCoord('tilt', 'P1'), 'TILT_D13', 'sensor', true);
  arduinoTo('A0', busY(6), 340, pinCoord('ldr', 'B'), 'LDR_A0', 'sensor', true);
  arduinoTo('A1', busY(8), 352, pinCoord('mic', 'AOUT'), 'MIC_AOUT', 'sensor', true);
  arduinoTo('D4', busY(11), 368, pinCoord('mic', 'DO'), 'MIC_DO', 'sensor', true);
  arduinoTo('A4', busY(9), 358, pinCoord('lcd', 'SDA'), 'LCD_SDA', 'i2c', true);
  arduinoTo('A5', busY(10), 364, pinCoord('lcd', 'SCL'), 'LCD_SCL', 'i2c', true);

  // The A0 node also feeds the 10 kOhm divider resistor: approach H23 from the
  // right at row-H level so the two A0 wires never share a vertical segment.
  const a0 = pinCoord('arduino', 'A0');
  addRoute(
    'LDR_R10K',
    [a0, { x: a0.x, y: 260 }, { x: 346, y: 260 }, { x: 346, y: busY(7) },
      { x: 700, y: busY(7) }, { x: 700, y: pinCoord('r10k_ldr', 'X').y },
      pinCoord('r10k_ldr', 'X')],
    'sensor',
    busY(7),
  );

  // ---- Rail feeders: short vertical jumpers at each part's own column ----
  addRoute('LDR_VCC', [railPin('W23'), pinCoord('ldr', 'A')], 'power');
  addRoute('LDR_GND', [pinCoord('r10k_ldr', 'Y'), railPin('X25')], 'power');
  addRoute('TILT_GND', [pinCoord('tilt', 'P2'), railPin('Z28')], 'power');
  addRoute(
    'BZ_MINUS',
    // E33 and X33 are the same column: one straight vertical jumper.
    [pinCoord('buzzer', 'MINUS'), railPin('X33')],
    'power',
  );
  addRoute('DHT_VCC', [railPin('W34'), pinCoord('dht', 'VCC')], 'power');
  addRoute('DHT_GND', [pinCoord('dht', 'GND'), railPin('X36')], 'power');
  addRoute('DHT_PULLUP_VCC', [pinCoord('r10k_dht', 'Y'), railPin('W37')], 'power');
  // In-group links (same 5-hole strip): plain short verticals.
  addRoute('DHT_PULLUP', [pinCoord('dht', 'DATA'), pinCoord('r10k_dht', 'X')], 'sensor');
  addRoute('BZ_R220_PLUS', [pinCoord('r220_buzzer', 'Y'), pinCoord('buzzer', 'PLUS')], 'buzzer');

  // ---- External modules fed from the bottom rails ------------------------
  const micVcc = pinCoord('mic', 'VCC');
  const micGnd = pinCoord('mic', 'GND');
  addRoute(
    'MIC_VCC',
    [micVcc, { x: 552, y: micVcc.y }, { x: 552, y: 500 },
      { x: railPin('Y40').x, y: 500 }, railPin('Y40')],
    'power',
    500,
  );
  addRoute(
    'MIC_GND',
    [micGnd, { x: micGnd.x, y: 512 }, { x: railPin('Z41').x, y: 512 }, railPin('Z41')],
    'power',
    512,
  );
  const lcdVcc = pinCoord('lcd', 'VCC');
  const lcdGnd = pinCoord('lcd', 'GND');
  addRoute(
    'LCD_VCC',
    [lcdVcc, { x: lcdVcc.x, y: 518 }, { x: railPin('Y45').x, y: 518 }, railPin('Y45')],
    'power',
    518,
  );
  addRoute(
    'LCD_GND',
    [lcdGnd, { x: lcdGnd.x, y: 524 }, { x: railPin('Z46').x, y: 524 }, railPin('Z46')],
    'power',
    524,
  );
}

/** Rebuild all routes; called once after connector binding is complete. */
export function rebuildWireRoutes() {
  buildWireRoutes();
}

// ---------- Assembly steps ----------
export const assemblySteps: AssemblyStep[] = [
  {
    id: 'step1', title: 'Подготовка Arduino, макетной платы и шин питания',
    components: ['arduino', 'breadboard'],
    connectionIds: ['JUMPER_PLUS_TOP', 'JUMPER_GND_TOP'],
    explanation: 'Установите Arduino UNO R3 и макетную плату на рабочую поверхность. Перемычками соедините верхние и нижние шины питания макетки: нижняя красная (bot+, отверстие y5) с верхней красной (top+, w5) и нижнюю синюю (bot−, z5) с верхней синей (top−, x5). Отверстия y3/z3 оставьте свободными — в них войдут провода питания Arduino на следующем шаге (в одно отверстие — один штырёк). Питание пока не подключайте.',
    check: 'Обе перемычки стоят: верхние и нижние рельсы + и − соединены между собой.',
  },
  {
    id: 'step2', title: 'Питание от Arduino на шины макетки',
    components: ['arduino', 'breadboard'],
    connectionIds: ['PWR_5V_RAIL', 'PWR_GND_RAIL'],
    explanation: 'Подключите 5 В Arduino в нижнюю красную шину (bot+, отверстие y3) и GND — в нижнюю синюю (bot−, z3). Теперь все четыре рельса макетки под напряжением.',
    warnings: ['Не путайте полярность: красные рельсы W/Y — это +5 В, синие X/Z — GND.'],
    check: 'Красный провод — 5 В (y3), чёрный — GND (z3).',
  },
  {
    id: 'step3', title: 'Сдвиговый регистр SN74HC595N',
    components: ['hc595', 'breadboard'],
    connectionIds: ['HC_VCC', 'HC_GND', 'HC_OE', 'HC_MR', 'HC_DS', 'HC_SHCP', 'HC_STCP'],
    explanation: 'Установите SN74HC595N поперёк центральной канавки (ножки в e4..e11 и f4..f11). Питание — короткими перемычками в рельсы: VCC → верхн. + (w4), MR → верхн. + (w10), OE → верхн. − (x7), GND → нижн. − (z11). Данные и тактирование — с D8/D9/D10.',
    warnings: ['OE — на GND, MR — на 5 В.'],
    check: 'Все семь соединений регистра выполнены.',
  },
  {
    id: 'step4', title: 'LED-матрица 1588BS и резисторы 1 кОм',
    components: ['matrix', 'r1k_pool', 'hc595'],
    connectionIds: [
      'HC_Q0_C1', 'HC_Q1_C2', 'HC_Q2_C3', 'HC_Q3_C4', 'HC_Q4_C5', 'HC_Q5_C6', 'HC_Q6_C7', 'HC_Q7_C8',
      'ROW1_ANODE', 'ROW2_ANODE', 'ROW3_ANODE', 'ROW4_ANODE', 'ROW5_ANODE', 'ROW6_ANODE', 'ROW7_ANODE', 'ROW8_ANODE',
    ],
    explanation: 'Воткните 8 резисторов 1 кОм вертикально через канавку в колонки 13..20 (верхняя ножка в ряд e, нижняя — в ряд f). Провода от Q0–Q7 заходят в верхние группы этих колонок (a..e), а провода на катоды C1–C8 матрицы уходят из нижних групп (f..j) параллельными дорожками к M1. Строки R1–R8 — напрямую к D2–D7, A2, A3. На схеме M1 показана справа проводами; в жизни её можно воткнуть и в правые свободные колонки макетки.',
    warnings: ['Не перепутайте аноды и катоды: диодный тест обязателен.', 'Строковые выводы Arduino не должны замыкаться между собой.', 'Резисторы 1 кОм обязательны в каждой цепи столбца.'],
    check: '8 столбцов через 1 кОм (e13..e20 → f13..f20) и 8 строк напрямую к D2–D7/A2/A3 подключены.',
  },
  {
    id: 'step5', title: 'LDR и микрофон',
    components: ['ldr', 'r10k_ldr', 'mic'],
    connectionIds: ['LDR_VCC', 'LDR_A0', 'LDR_R10K', 'LDR_GND', 'MIC_VCC', 'MIC_GND', 'MIC_AOUT', 'MIC_DO'],
    explanation: 'LDR воткните в колонку 23 через канавку (ноги e23/f23), резистор 10 кОм — горизонтально по ряду h: h23/h25: верхняя шина + (w23) → LDR → узел f23..j23 → A0 и 10 кОм (h23) → верхняя шина − (x25, та же колонка 25). Микрофонный модуль оставьте рядом с платой: VCC → нижн. + (y40), GND → нижн. − (z41), AOUT → A1, DO → D4.',
    check: 'A0 реагирует на свет, A1 — на звук, D4 — на цифровой сигнал DO.',
  },
  {
    id: 'step6', title: 'SW-520D и DHT11',
    components: ['tilt', 'dht', 'r10k_dht'],
    connectionIds: ['TILT_D13', 'TILT_GND', 'DHT_VCC', 'DHT_GND', 'DHT_DATA', 'DHT_PULLUP', 'DHT_PULLUP_VCC'],
    explanation: 'SW-520D воткните в e27/f28: контакт e27 → D13, контакт f28 → нижн. − (z28). DHT11 воткните одной прямой линией в нижнюю половину колонок 34..36 (ножки f34, f35, f36): VCC (f34) → верхн. + (w34), DATA (f35) → D12 и через pull-up 10 кОм (h35 — та же полоска f35..j35, h37 → верхн. + w37), GND (f36) → верхн. − (x36).',
    check: 'При наклоне D13 замыкается на GND; DATA DHT11 подтянут к 5 В.',
  },
  {
    id: 'step7', title: 'LCD1602A (I2C)',
    components: ['lcd'],
    connectionIds: ['LCD_VCC', 'LCD_GND', 'LCD_SDA', 'LCD_SCL'],
    explanation: 'LCD оставьте справа от макетки: VCC → нижн. + (y45), GND → нижн. − (z46), SDA → A4, SCL → A5.',
    check: 'Адрес I2C обычно 0x27 или 0x3F.',
  },
  {
    id: 'step8', title: 'Зуммер через 220 Ом',
    components: ['buzzer', 'r220_buzzer'],
    connectionIds: ['BZ_D11_R220', 'BZ_R220_PLUS', 'BZ_MINUS'],
    explanation: 'Резистор 220 Ом воткните через канавку в колонку 30 (e30/f30), зуммер — в h30/e33: D11 → e30, узел f30..j30 (f30→h30) → «+» зуммера, «−» зуммера (e33) → верхн. − (x33, та же колонка 33) короткой перемычкой.',
    warnings: ['Не подключайте зуммер к D11 напрямую.'],
    check: 'Резистор 220 Ом стоит последовательно с зуммером.',
  },
  {
    id: 'step9', title: 'Финальная проверка и загрузка',
    components: [],
    connectionIds: [],
    explanation: 'Проверьте общую землю и отсутствие коротких замыканий, затем загрузите ArduinoPet.ino и откройте Serial Monitor.',
    check: 'Питомец реагирует на свет, звук, наклон; ошибок I2C/DHT11 нет.',
  },
];

export const pinMap = {
  LDR: 'A0',
  MIC: 'A1',
  MATRIX_ROWS: [...MATRIX_ROW_PINS],
  HC595_DATA: 'D8',
  HC595_CLOCK: 'D9',
  HC595_LATCH: 'D10',
  BUZZER: 'D11',
  DHT11: 'D12',
  TILT: 'D13',
  LCD_SDA: 'A4',
  LCD_SCL: 'A5',
};

// helper for components by id
// ---------- Wire routes (simplified polylines) ----------
export interface Matrix1588BsPin {
  physicalPin: number;
  connector: string;
  logicalFunction: string;
  type: 'anode' | 'cathode';
  row: number | null;
  column: number | null;
  x: number;
  y: number;
}

export const MATRIX_1588BS_PINOUT: Matrix1588BsPin[] = [
  { physicalPin: 1, connector: 'connector0', logicalFunction: 'Row4', type: 'anode', row: 4, column: null, x: 0, y: 0 },
  { physicalPin: 2, connector: 'connector1', logicalFunction: 'Row6', type: 'anode', row: 6, column: null, x: 0, y: 0 },
  { physicalPin: 3, connector: 'connector2', logicalFunction: 'Column1', type: 'cathode', row: null, column: 1, x: 0, y: 0 },
  { physicalPin: 4, connector: 'connector3', logicalFunction: 'Column2', type: 'cathode', row: null, column: 2, x: 0, y: 0 },
  { physicalPin: 5, connector: 'connector4', logicalFunction: 'Row7', type: 'anode', row: 7, column: null, x: 0, y: 0 },
  { physicalPin: 6, connector: 'connector5', logicalFunction: 'Column4', type: 'cathode', row: null, column: 4, x: 0, y: 0 },
  { physicalPin: 7, connector: 'connector6', logicalFunction: 'Row5', type: 'anode', row: 5, column: null, x: 0, y: 0 },
  { physicalPin: 8, connector: 'connector7', logicalFunction: 'Row2', type: 'anode', row: 2, column: null, x: 0, y: 0 },
  { physicalPin: 9, connector: 'connector8', logicalFunction: 'Row0', type: 'anode', row: 0, column: null, x: 0, y: 0 },
  { physicalPin: 10, connector: 'connector9', logicalFunction: 'Column3', type: 'cathode', row: null, column: 3, x: 0, y: 0 },
  { physicalPin: 11, connector: 'connector10', logicalFunction: 'Column5', type: 'cathode', row: null, column: 5, x: 0, y: 0 },
  { physicalPin: 12, connector: 'connector11', logicalFunction: 'Row3', type: 'anode', row: 3, column: null, x: 0, y: 0 },
  { physicalPin: 13, connector: 'connector12', logicalFunction: 'Column0', type: 'cathode', row: null, column: 0, x: 0, y: 0 },
  { physicalPin: 14, connector: 'connector13', logicalFunction: 'Row1', type: 'anode', row: 1, column: null, x: 0, y: 0 },
  { physicalPin: 15, connector: 'connector14', logicalFunction: 'Column6', type: 'cathode', row: null, column: 6, x: 0, y: 0 },
  { physicalPin: 16, connector: 'connector15', logicalFunction: 'Column7', type: 'cathode', row: null, column: 7, x: 0, y: 0 },
];

// Bind matrix pins to the real SVG connector coordinates.
const matrixComponent = componentById['matrix'];
const matrixGeometry = imageGeometry('matrix.svg', matrixComponent);
for (const entry of MATRIX_1588BS_PINOUT) {
  const connector = matrixGeometry.connectors.find((c) => c.number === entry.physicalPin - 1);
  if (!connector) throw new Error(`matrix connector missing for ${entry.logicalFunction}`);
  const world = matrixGeometry.toWorld(connector.cx, connector.cy);
  entry.x = world.x;
  entry.y = world.y;
  // Keep the logical component pin list aligned with the real connectors.
  const logicalId = entry.type === 'anode' ? `R${entry.row! + 1}` : `C${entry.column! + 1}`;
  const logicalPin = matrixComponent.pins.find((p) => p.id === logicalId);
  if (logicalPin) {
    logicalPin.x = world.x;
    logicalPin.y = world.y;
    logicalPin.connector = connector.id;
  }
}

// ---------- LCD1602A (Fritzing part has 16 pins; project uses I2C subset) ----------
const lcdComponent = componentById['lcd'];
const lcdGeometry = imageGeometry('lcd_i2c.svg', lcdComponent);
// Bind the four project-level contacts to the first four physical connectors.
const lcdPinMap: Record<string, number> = { VCC: 0, GND: 1, SDA: 2, SCL: 3 };
for (const pin of lcdComponent.pins) {
  const num = lcdPinMap[pin.id];
  if (num === undefined) continue;
  const connector = lcdGeometry.connectors.find((c) => c.number === num);
  if (!connector) continue;
  const world = lcdGeometry.toWorld(connector.cx, connector.cy);
  pin.x = world.x;
  pin.y = world.y;
  pin.connector = connector.id;
}

// Every connector is bound now: build the final orthogonal wire routes.
buildWireRoutes();

// Electrical safety (worst case): one full row lit, 8 LEDs.
export const MATRIX_LED_FORWARD_VOLTAGE = 2.0; // V, typical red LED
export const MATRIX_COLUMN_RESISTOR = 1000; // ohm, from project connections
export const MATRIX_COLUMN_RESISTOR_LABEL = '1 кОм';
// Carbon-film resistors are commonly ±5%. The absolute worst-case LED current
// uses the low end of that tolerance. 1% parts reduce the row worst case to ~27.9 mA.
export const MATRIX_COLUMN_RESISTOR_TOLERANCE = 0.05;
export const MATRIX_COLUMN_RESISTOR_MIN_OHM = MATRIX_COLUMN_RESISTOR * (1 - MATRIX_COLUMN_RESISTOR_TOLERANCE);
export const MATRIX_VCC = 5; // V
export const MATRIX_LED_CURRENT_MA = ((MATRIX_VCC - MATRIX_LED_FORWARD_VOLTAGE) / MATRIX_COLUMN_RESISTOR) * 1000;
export const MATRIX_WORST_CASE_ROW_CURRENT_MA = MATRIX_LED_CURRENT_MA * 8;
export const MATRIX_ARDUINO_PIN_LIMIT_MA = 20; // recommended
export const MATRIX_ARDUINO_ABSOLUTE_LIMIT_MA = 40;
export const MATRIX_HC595_PIN_LIMIT_MA = 6; // recommended per output
export const MATRIX_HC595_TOTAL_LIMIT_MA = 70;

// ---------- Прямое управление анодными строками ----------
// 8 анодов строк подключены к D2–D7, A2, A3 напрямую, без дешифратора и PNP-ключей.
// Прошивка держит в каждом слоте не более 6 светодиодов строки (см. FACE_*),
// поэтому пиковый ток строкового вывода с учётом падения на HC595:
//   I_ROW_FACE_PEAK = (5.25 − 1.8 − 0.33) / 1 кОм × 6 ≈ 18.7 мА.
// Это ниже рекомендуемых 20 мА ATmega328P. Полная строка из 8 LED в штатных
// лицах не встречается; даже расчётный пик ≈ 25 мА остаётся ниже абсолютного
// максимума 40 мА. Граница при неизвестном Vf (Vf = 0) для 6 LED ≈ 33 мА < 40 мА.
export const MATRIX_ROW_FACE_MAX_LEDS = 6;
export const MATRIX_ROW_PIN_RECOMMENDED_MA = 20; // ATmega328P recommended
export const MATRIX_ROW_PIN_ABS_MAX_MA = 40; // ATmega328P absolute maximum
export const MATRIX_HC595_VOL_AT_LED_V = 0.33; // V_OL at 6 mA, VCC = 4.5 V

export const LED_VF_NOM_V = 2.0;
// CHANGLI 1588ΔS datasheet (via HESTORE): Vf typ 1.8 V, max 2.3 V at If = 20 mA.
// A minimum Vf is NOT specified, so 1.8 V must not be used as a guaranteed lower
// bound. The design corner below uses the typical value and is therefore an
// engineering estimate; the mathematical bound further down assumes Vf = 0.
export const LED_VF_TYP_V = 1.8;
export const LED_VF_MAX_V = 2.3;
export const VCC_MIN_V = 4.75;
export const VCC_NOM_V = 5.0;
export const VCC_MAX_V = 5.25;
export const I_LED_NOM_MA = (VCC_NOM_V - LED_VF_NOM_V) / (MATRIX_COLUMN_RESISTOR / 1000);
// Design corner: 5.25 V, Vf typical, nominal 1 kOhm.
export const I_LED_MAX_MA = (VCC_MAX_V - LED_VF_TYP_V) / (MATRIX_COLUMN_RESISTOR / 1000);
export const I_ROW_MAX_MA = I_LED_MAX_MA * 8;
// Tolerance-inclusive design corner: 1 kOhm −5 % = 950 Ohm.
export const I_LED_ABS_MAX_MA = (VCC_MAX_V - LED_VF_TYP_V) / (MATRIX_COLUMN_RESISTOR_MIN_OHM / 1000);
export const I_ROW_ABS_MAX_MA = I_LED_ABS_MAX_MA * 8;
// Strict mathematical bound with the unknown Vf minimum taken as 0 V and
// R_col = 950 Ohm. This is not an operating point, only a limit that cannot be
// exceeded by the passive circuit.
export const I_LED_BOUND_MAX_MA = (VCC_MAX_V * 1000) / MATRIX_COLUMN_RESISTOR_MIN_OHM;
export const I_ROW_BOUND_MAX_MA = I_LED_BOUND_MAX_MA * 8;

// Per-pin row current with the HC595 output drop included.
// Face corner: 6 LEDs (the heaviest firmware face row).
export const I_LED_FACE_MA =
  (VCC_MAX_V - LED_VF_TYP_V - MATRIX_HC595_VOL_AT_LED_V) / (MATRIX_COLUMN_RESISTOR / 1000);
export const I_ROW_FACE_PEAK_MA = I_LED_FACE_MA * MATRIX_ROW_FACE_MAX_LEDS;
export const I_LED_FACE_ABS_MA =
  (VCC_MAX_V - LED_VF_TYP_V - MATRIX_HC595_VOL_AT_LED_V) / (MATRIX_COLUMN_RESISTOR_MIN_OHM / 1000);
export const I_ROW_FACE_ABS_MA = I_LED_FACE_ABS_MA * MATRIX_ROW_FACE_MAX_LEDS;
export const I_ROW_FACE_BOUND_MA = I_LED_BOUND_MAX_MA * MATRIX_ROW_FACE_MAX_LEDS;

// Full 8-LED row (not produced by the firmware faces, kept as a scenario bound).
export const I_ROW_FULL_PEAK_MA = I_LED_FACE_MA * 8;
export const I_ROW_FULL_ABS_MA = I_LED_FACE_ABS_MA * 8;

// Buzzer series resistor: D11 -> 220 Ohm -> buzzer -> GND.
export const BUZZER_RESISTOR_TOLERANCE = 0.05;
export const BUZZER_RESISTOR_MIN_OHM = BUZZER_RESISTOR_OHM * (1 - BUZZER_RESISTOR_TOLERANCE);
export const BUZZER_MAX_CURRENT_MA = (VCC_NOM_V * 1000) / BUZZER_RESISTOR_MIN_OHM;
export const BUZZER_PIN_ABS_MAX_MA = MATRIX_ROW_PIN_ABS_MAX_MA;

// ---------- Matrix scanning timing ----------
// One row is active at a time. A row stays on for MATRIX_ROW_SLOT_MS, then
// the next row is selected. Eight slots form one full frame.
export const MATRIX_SCAN_ROWS = 8;
export const MATRIX_ROW_SLOT_MS = 2;
export const MATRIX_FRAME_MS = MATRIX_SCAN_ROWS * MATRIX_ROW_SLOT_MS; // 16 ms
export const MATRIX_FRAME_HZ = 1000 / MATRIX_FRAME_MS; // 62.5 Hz
export const MATRIX_ROW_SLOT_HZ = 1000 / MATRIX_ROW_SLOT_MS; // 500 slots/s
export const MATRIX_ROW_ON_HZ = MATRIX_FRAME_HZ; // each row turns on 62.5 times/s
export const MATRIX_DUTY = 1 / MATRIX_SCAN_ROWS; // 0.125

// ---------- Average currents (multiplication by duty cycle) ----------
// An individual LED conducts only during its own 2 ms slot, so its average is
// peak * 1/8. A row pin also sources current only in its own slot.
export const I_LED_AVG_MA = I_LED_MAX_MA * MATRIX_DUTY; // 0.43125 mA
export const I_ROW_AVG_MA = I_ROW_MAX_MA * MATRIX_DUTY; // 3.45 mA per row pin
// Scenario A: only one row is lit. The supply sees 27.6 mA for 2 ms and 0 for
// the other 14 ms, so the matrix average is 3.45 mA.
export const I_MATRIX_AVG_ONE_ROW_MA = I_ROW_MAX_MA * MATRIX_DUTY; // 3.45 mA
// Scenario B: all 64 LEDs are lit. Every slot contains a fully lit row, so the
// supply sees 27.6 mA in every slot and the matrix average is also 27.6 mA.
// The 1/8 factor applies to each LED/row pin, NOT to the whole matrix.
export const I_MATRIX_AVG_ALL_LEDS_MA = I_ROW_MAX_MA; // 27.6 mA
// Absolute worst case with ±5 % column resistors: 29.05 mA.
export const I_MATRIX_AVG_ALL_LEDS_ABS_MA = I_ROW_ABS_MAX_MA;
// Mathematical bound with Vf = 0 and R_col = 950 Ohm: 44.2 mA.
export const I_MATRIX_AVG_ALL_LEDS_BOUND_MA = I_ROW_BOUND_MAX_MA;
export const MATRIX_FACE_MAX_LEDS = 28; // HAPPY face, max lit pixels in firmware
export const I_MATRIX_AVG_FACE_MA = MATRIX_FACE_MAX_LEDS * I_LED_AVG_MA; // 12.075 mA

// ATmega328P absolute maximum for the VCC/GND pins (not an operating target).
export const ARDUINO_PACKAGE_ABS_MAX_MA = 200;

// ---------- SN74HC595N limits and thermal check (TI SCLS041J) ----------
// 6 mA is the specified output drive condition at 5 V (VOL/VOH are tested at
// 4/6 mA). 35 mA per output and 70 mA through VCC/GND are ABSOLUTE MAXIMUMS.
export const HC595_OUT_SPEC_MA = 6;
export const HC595_OUT_ABS_MAX_MA = 35;
export const HC595_PACKAGE_ABS_MAX_MA = 70;
export const HC595_VOL_MAX_V = 0.33; // max at IOL = 6 mA, VCC = 4.5 V, SN74
export const HC595_ICC_MAX_MA = 0.16; // 160 uA max at 6 V
export const HC595_THETA_JA_C_PER_W = 67; // N (PDIP-16), TI SCLS041J §6.4
export const HC595_OUT_POWER_MW = 8 * I_LED_MAX_MA * HC595_VOL_MAX_V; // 9.108 mW
export const HC595_LOGIC_POWER_MW = HC595_ICC_MAX_MA * VCC_NOM_V; // 0.8 mW
export const HC595_TOTAL_POWER_MW = HC595_OUT_POWER_MW + HC595_LOGIC_POWER_MW; // 9.908 mW
export const HC595_TEMP_RISE_C = (HC595_TOTAL_POWER_MW / 1000) * HC595_THETA_JA_C_PER_W; // ~0.66 C
export const HC595_DESIGN_PACKAGE_MAX_MA = HC595_OUT_SPEC_MA * 8; // 48 mA, below 70 mA abs max

// One HC595 output drives one column; with a single active row it carries at
// most one LED (I_LED_MAX_MA). The package sees a whole active row at once.
export const HC595_OUT_MAX_MA = I_LED_MAX_MA; // 3.45 mA per output
export const HC595_OUT_LIMIT_MA = HC595_OUT_SPEC_MA; // 6 mA specified drive
export const HC595_PACKAGE_MAX_MA = I_ROW_MAX_MA; // 27.6 mA simultaneous
export const HC595_PACKAGE_LIMIT_MA = HC595_PACKAGE_ABS_MAX_MA; // 70 mA absolute max

// ---------- 5 V power budget ----------
export const DHT11_AVG_MA = 0.5;
export const DHT11_PEAK_MA = 2.5;
// LDR 5516 divider: 5 V / (10 kOhm fixed + 10 kOhm bright LDR) = 0.25 mA.
export const LDR_FIXED_RESISTOR_OHM = 10000;
export const LDR_DIVIDER_MAX_MA = VCC_NOM_V / ((LDR_FIXED_RESISTOR_OHM + 10000) / 1000);
// SW-520D with the ATmega internal pull-up (20 kOhm worst case) = 0.25 mA.
export const TILT_PULLUP_MAX_MA = VCC_NOM_V / 20;

export type PowerLoadKind = 'known' | 'calculated' | 'unknown';
export type PowerScenario = 'idle' | 'normal' | 'row8' | 'matrix64';

export interface PowerLoad {
  id: string;
  label: string;
  kind: PowerLoadKind;
  /** null means the current is not confirmed and must be measured. */
  currentMa: number | null;
  note: string;
}

export interface PowerBudget {
  scenario: PowerScenario;
  items: PowerLoad[];
  /** Sum of datasheet-confirmed loads only. */
  knownMa: number;
  /** Sum of loads derived from the project schematic and component values. */
  calculatedMa: number;
  /** knownMa + calculatedMa (lower bound; unknown loads are NOT included). */
  totalKnownMa: number;
  unknownIds: string[];
}

/**
 * Budget of the current drawn from the 5 V source.
 *
 * The matrix LED current and the HC595 output current are the same current, so
 * they are counted once (item matrix_leds). Base current is counted separately
 * because it is sourced by the MCU GPIO and returns to +5 V through the PNP.
 *
 * Loads whose current is not documented for the exact module in the kit are
 * returned with currentMa = null and are deliberately excluded from the sums.
 * They must be measured before the build can be called safe.
 */
export function computePowerBudget(scenario: PowerScenario): PowerBudget {
  const matrixMa =
    scenario === 'matrix64' ? I_MATRIX_AVG_ALL_LEDS_ABS_MA
    : scenario === 'normal' ? I_MATRIX_AVG_FACE_MA
    : scenario === 'row8' ? I_MATRIX_AVG_ONE_ROW_MA
    : 0;
  const dhtMa = scenario === 'matrix64' ? DHT11_PEAK_MA : DHT11_AVG_MA;

  const items: PowerLoad[] = [
    {
      id: 'arduino_uno_board', label: 'Arduino UNO R3 (плата целиком)',
      kind: 'unknown', currentMa: null,
      note: 'Собственное потребление платы (ATmega328P, USB-UART, индикаторы, стабилизатор) не задано одним числом в datasheet. Требуется измерение.',
    },
    {
      id: 'hc595_logic', label: 'SN74HC595N (логика, ICC)',
      kind: 'known', currentMa: HC595_ICC_MAX_MA,
      note: 'TI SCLS041J: ICC max 160 мкА при 6 В. Ток выходов учтён в строке матрицы.',
    },
    {
      id: 'dht11', label: 'DHT11',
      kind: 'known', currentMa: dhtMa,
      note: scenario === 'matrix64'
        ? 'Максимальный ток преобразования 2.5 мА (datasheet).'
        : 'Средний ток 0.5 мА; пик преобразования 2.5 мА учтён в сценарии максимальной нагрузки.',
    },
    {
      id: 'ldr_divider', label: 'LDR 5516 + 10 кОм',
      kind: 'calculated', currentMa: LDR_DIVIDER_MAX_MA,
      note: 'Верхняя оценка при ярком свете: 5 В / 20 кОм.',
    },
    {
      id: 'tilt_pullup', label: 'SW-520D + внутренняя подтяжка',
      kind: 'calculated', currentMa: TILT_PULLUP_MAX_MA,
      note: 'Замкнутый контакт при внутренней подтяжке 20 кОм; при разомкнутом ток 0.',
    },
    {
      id: 'matrix_leds', label: 'LED-матрица 1588BS (прямые строки + HC595)',
      kind: 'calculated', currentMa: matrixMa,
      note: scenario === 'matrix64'
        ? 'Средний ток за кадр при всех 64 LED и допуске резисторов столбцов −5 %. Ток течёт от строковых выводов D2–D7/A2/A3 через светодиоды в HC595 и учтён один раз.'
        : 'Средний ток за полный кадр; в каждом слоте активна одна строка. Ток строковых выводов и выходов HC595 — один и тот же ток, поэтому он учтён один раз.',
    },
    {
      id: 'lcd_module', label: 'LCD1602A + I2C-модуль (с подсветкой)',
      kind: 'unknown', currentMa: null,
      note: 'Ток подсветки и I2C-платы зависит от конкретного модуля. Требуется измерение или datasheet модуля.',
    },
    {
      id: 'microphone_module', label: 'Микрофонный модуль',
      kind: 'unknown', currentMa: null,
      note: 'Модель модуля не зафиксирована (LM393 / MAX4466 / MAX9814 имеют разный ток). Требуется измерение.',
    },
    {
      id: 'buzzer', label: 'Зуммер (тип не подтверждён)',
      kind: 'unknown', currentMa: null,
      note: 'Тип и ток зуммера не подтверждены. Резистор 220 Ом ограничивает ток D11 до ≈23.9 мА даже при коротком замыкании (ниже 40 мА абс. макс.), но тип зуммера всё равно нужно измерить.',
    },
  ];

  const sum = (kind: PowerLoadKind) =>
    items.filter((i) => i.kind === kind).reduce((acc, i) => acc + (i.currentMa ?? 0), 0);
  const knownMa = sum('known');
  const calculatedMa = sum('calculated');

  return {
    scenario,
    items,
    knownMa,
    calculatedMa,
    totalKnownMa: knownMa + calculatedMa,
    unknownIds: items.filter((i) => i.kind === 'unknown').map((i) => i.id),
  };
}

export interface RowDriverIssue { code: string; message: string }

/**
 * Audit the direct-row matrix driver:
 * - 8 unique row GPIOs D2–D7, A2, A3 wired straight to matrix anodes R1–R8;
 * - 8 column cathodes from HC595 through >= 1 kOhm;
 * - 220 Ohm in series with the buzzer on D11;
 * - no legacy decoder/transistor parts;
 * - current limits stay within the ATmega/HC595 ratings.
 */
export function auditMatrixDriver(
  conns: Connection[] = connections,
  pinout: Matrix1588BsPin[] = MATRIX_1588BS_PINOUT,
): RowDriverIssue[] {
  const issues: RowDriverIssue[] = [];

  // Matrix polarity.
  const anodes = pinout.filter((p) => p.type === 'anode');
  const cathodes = pinout.filter((p) => p.type === 'cathode');
  if (anodes.length !== 8 || cathodes.length !== 8) {
    issues.push({ code: 'PINOUT_COUNT', message: 'expected 8 anodes and 8 cathodes' });
  }
  if (anodes.some((p) => p.row === null) || cathodes.some((p) => p.column === null)) {
    issues.push({ code: 'PINOUT_FUNCTION', message: 'row/column function missing' });
  }

  // Legacy parts must not come back.
  if (conns.some((c) => c.from.component === 'hc138' || c.to.component === 'hc138')) {
    issues.push({ code: 'LEGACY_DECODER', message: 'SN74HC138N is no longer part of the design' });
  }
  if (componentById['hc138'] || components.some((c) => /^Q[1-8]$/.test(c.id) || /^R[BPD]\d+$/.test(c.id))) {
    issues.push({ code: 'LEGACY_DRIVER_PARTS', message: 'legacy BC327/base/pull-down parts are still present' });
  }

  // Every row: exactly one direct Arduino -> matrix anode connection.
  for (let n = 1; n <= 8; n += 1) {
    const expectedPin = MATRIX_ROW_PINS[n - 1];
    const id = `ROW${n}_ANODE`;
    const c = conns.find((x) => x.id === id);
    if (!c || c.from.component !== 'arduino' || c.from.pin !== expectedPin ||
        c.to.component !== 'matrix' || c.to.pin !== `R${n}`) {
      issues.push({ code: 'ROW_WIRING', message: `${id} must connect Arduino ${expectedPin} directly to matrix R${n}` });
    }
    // Any additional Arduino -> anode path would mean a second driver.
    for (const other of conns) {
      if (other.id === id) continue;
      const fromArduino = other.from.component === 'arduino';
      const toArduino = other.to.component === 'arduino';
      if (!fromArduino && !toArduino) continue;
      const otherComp = fromArduino ? other.to.component : other.from.component;
      const anodePin = fromArduino ? other.to.pin : other.from.pin;
      if (otherComp === 'matrix' && anodePin === `R${n}`) {
        issues.push({ code: 'ROW_DOUBLE_DRIVE', message: `matrix R${n} has more than one Arduino connection (${other.id})` });
      }
    }
  }
  const wiredRowPins = new Set(
    conns
      .filter((c) => c.from.component === 'arduino' && c.to.component === 'matrix' && /^R\d+$/.test(c.to.pin))
      .map((c) => c.from.pin)
  );
  if (wiredRowPins.size !== 8) {
    issues.push({ code: 'ROW_PIN_COUNT', message: `expected 8 unique row pins, got ${wiredRowPins.size}` });
  }
  for (const pin of MATRIX_ROW_PINS) {
    if (!wiredRowPins.has(pin)) {
      issues.push({ code: 'ROW_PIN_UNUSED', message: `configured row pin ${pin} is not wired` });
    }
  }

  // Columns: 8 HC595 outputs through at least 1 kOhm.
  const colConns = conns.filter((c) => c.id.startsWith('HC_Q'));
  if (colConns.length !== 8) {
    issues.push({ code: 'COLUMN_COUNT', message: 'expected 8 column connections' });
  }
  for (const c of colConns) {
    if (c.resistor !== MATRIX_COLUMN_RESISTOR_LABEL) {
      issues.push({ code: 'COLUMN_RESISTOR', message: `${c.id} must use a ${MATRIX_COLUMN_RESISTOR_LABEL} resistor` });
    }
  }

  // Buzzer: D11 -> 220 Ohm -> buzzer(+) ; buzzer(-) -> GND.
  const buzzerResistor = conns.find((c) => c.id === 'BZ_D11_R220');
  if (!buzzerResistor || buzzerResistor.from.component !== 'arduino' || buzzerResistor.from.pin !== 'D11' ||
      buzzerResistor.to.component !== 'r220_buzzer' || buzzerResistor.to.pin !== 'X') {
    issues.push({ code: 'BUZZER_WIRING', message: 'D11 must go through the 220 Ohm resistor to the buzzer' });
  }
  if (!buzzerResistor || buzzerResistor.resistor !== BUZZER_RESISTOR_LABEL) {
    issues.push({ code: 'BUZZER_RESISTOR', message: `buzzer series resistor must be ${BUZZER_RESISTOR_LABEL}` });
  }
  const buzzerPlus = conns.find((c) => c.id === 'BZ_R220_PLUS');
  if (!buzzerPlus || buzzerPlus.from.component !== 'r220_buzzer' || buzzerPlus.to.component !== 'buzzer' ||
      buzzerPlus.to.pin !== 'PLUS') {
    issues.push({ code: 'BUZZER_WIRING', message: '220 Ohm resistor must feed buzzer(+)' });
  }
  const buzzerMinus = conns.find((c) => c.id === 'BZ_MINUS');
  const buzzerMinusHole = buzzerMinus && buzzerMinus.to.component === 'breadboard'
    ? breadboardHoleById[buzzerMinus.to.pin]
    : undefined;
  if (!buzzerMinus || buzzerMinus.from.component !== 'buzzer' ||
      !buzzerMinusHole || !buzzerMinusHole.zone.startsWith('rail-') ||
      !(RAIL_MINUS_ROWS as readonly string[]).includes(buzzerMinusHole.row)) {
    issues.push({ code: 'BUZZER_WIRING', message: 'buzzer(-) must return to a GND rail hole (X/Z)' });
  }

  // Current limits.
  if (HC595_OUT_MAX_MA > HC595_OUT_SPEC_MA) {
    issues.push({ code: 'HC595_OUT_OVER', message: `per-output current ${HC595_OUT_MAX_MA.toFixed(2)} mA exceeds the ${HC595_OUT_SPEC_MA} mA specified drive condition` });
  }
  if (HC595_PACKAGE_MAX_MA > HC595_PACKAGE_ABS_MAX_MA) {
    issues.push({ code: 'HC595_PKG_OVER', message: `simultaneous output current ${HC595_PACKAGE_MAX_MA.toFixed(2)} mA exceeds ${HC595_PACKAGE_ABS_MAX_MA} mA absolute maximum` });
  }
  if (I_ROW_FACE_PEAK_MA > MATRIX_ROW_PIN_RECOMMENDED_MA) {
    issues.push({ code: 'ROW_PIN_RECOMMENDED_OVER', message: `face row peak ${I_ROW_FACE_PEAK_MA.toFixed(2)} mA exceeds the ${MATRIX_ROW_PIN_RECOMMENDED_MA} mA recommended GPIO current` });
  }
  if (I_ROW_FACE_ABS_MA > MATRIX_ROW_PIN_ABS_MAX_MA) {
    issues.push({ code: 'ROW_PIN_ABS_OVER', message: `face row worst case ${I_ROW_FACE_ABS_MA.toFixed(2)} mA exceeds the ${MATRIX_ROW_PIN_ABS_MAX_MA} mA absolute maximum` });
  }
  if (I_ROW_FACE_BOUND_MA > MATRIX_ROW_PIN_ABS_MAX_MA) {
    issues.push({ code: 'ROW_PIN_BOUND_OVER', message: `face row Vf=0 bound ${I_ROW_FACE_BOUND_MA.toFixed(2)} mA exceeds the ${MATRIX_ROW_PIN_ABS_MAX_MA} mA absolute maximum` });
  }
  if (BUZZER_MAX_CURRENT_MA > BUZZER_PIN_ABS_MAX_MA) {
    issues.push({ code: 'BUZZER_PIN_OVER', message: `buzzer short-circuit current ${BUZZER_MAX_CURRENT_MA.toFixed(2)} mA exceeds the ${BUZZER_PIN_ABS_MAX_MA} mA absolute maximum` });
  }

  return issues;
}

export function pinCoordOf(componentId: string, pinId: string) {
  return pinCoord(componentId, pinId);
}
