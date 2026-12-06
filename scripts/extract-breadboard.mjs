// Builds the exact breadboard hole model from the local Fritzing SVG + FZP.
//
// The SVG exposes every socket as a <g id="A1pin"> ... <circle .../> group, so
// hole centres are read from the actual artwork instead of an assumed grid.
// The FZP supplies the electrical bus membership for each socket.

import fs from 'fs';
import path from 'path';
import {
  apply,
  cumulativeTransform,
  localAnchor,
  parseSvg,
  parseXml,
  viewBoxOf,
} from './svg-utils.mjs';

const dir = path.resolve('public/fritzing');
const svgPath = path.join(dir, 'breadboard.svg');
const fzpPath = path.join(dir, 'breadboard.fzp');

const { doc, root } = parseSvg(fs.readFileSync(svgPath, 'utf8'));
if (doc.querySelector('parsererror')) throw new Error('breadboard.svg parse error');
const viewBox = viewBoxOf(root);

// Canonical placement of the breadboard <image> in the schematic canvas.
// The same object is written into the JSON and used by src/data/electrical.ts.
// w/h matches the viewBox aspect exactly, so preserveAspectRatio="meet" fills the
// box with no letterbox and the painted artwork coincides with breadboardHoles.
const placement = { x: 400, y: 90, w: Number((242 * viewBox.w / viewBox.h).toFixed(9)), h: 242 };

const fzp = parseXml(fs.readFileSync(fzpPath, 'utf8'));
if (fzp.querySelector('parsererror')) throw new Error('breadboard.fzp parse error');

const connectorNames = new Map();
for (const connector of Array.from(fzp.querySelectorAll('connector'))) {
  const id = connector.getAttribute('id');
  const name = connector.getAttribute('name');
  if (id) connectorNames.set(id, name ?? id);
}

const busByConnector = new Map();
for (const bus of Array.from(fzp.querySelectorAll('bus'))) {
  const busId = bus.getAttribute('id');
  for (const member of Array.from(bus.querySelectorAll('nodeMember'))) {
    const connectorId = member.getAttribute('connectorId');
    if (connectorId) busByConnector.set(connectorId, busId);
  }
}

const scale = Math.min(placement.w / viewBox.w, placement.h / viewBox.h);
const renderedW = viewBox.w * scale;
const renderedH = viewBox.h * scale;
const offsetX = placement.x + (placement.w - renderedW) / 2 - viewBox.x * scale;
const offsetY = placement.y + (placement.h - renderedH) / 2 - viewBox.y * scale;
const toWorld = (local) => ({ x: offsetX + local.x * scale, y: offsetY + local.y * scale });

const groups = Array.from(doc.querySelectorAll('#sockets > g'));
const holes = [];
for (const group of groups) {
  const groupId = group.getAttribute('id') || '';
  const match = /^pin(\d+)([A-Z]+)$/.exec(groupId);
  if (!match) continue;
  const circle = group.querySelector('circle');
  if (!circle) continue;
  const anchor = localAnchor(circle);
  if (!anchor) continue;
  const matrix = cumulativeTransform(circle);
  const local = apply(matrix, anchor.x, anchor.y);
    const id = `${match[2]}${match[1]}`;
    const row = match[2];
    const column = Number(match[1]);
  const isMain = /^[A-J]$/.test(row);
  const isRail = /^[WXYZ]$/.test(row);
  if (!isMain && !isRail) continue;

  let zone;
  let railSide = null;
  if (isMain) {
    zone = 'ABCDE'.includes(row) ? 'main-top' : 'main-bottom';
  } else {
    zone = row === 'W' || row === 'X' ? 'rail-top' : 'rail-bottom';
    railSide = row === 'W' || row === 'Z' ? 'outer' : 'inner';
  }

  holes.push({
    id,
    groupId,
    name: connectorNames.get(groupId) ?? groupId,
    zone,
    row,
    column,
    railSide,
    bus: busByConnector.get(groupId) ?? null,
    local: { x: local.x, y: local.y },
    world: toWorld(local),
  });
}

const main = holes.filter((h) => h.zone.startsWith('main-'));
const rails = holes.filter((h) => h.zone.startsWith('rail-'));
const mainColumns = [...new Set(main.map((h) => h.local.x))].sort((a, b) => a - b);
const mainRows = [...new Set(main.map((h) => h.row))].sort();
const railRows = [...new Set(rails.map((h) => h.row))].sort();

for (const hole of holes) {
  const sameZone = hole.zone.startsWith('main-') ? main : rails;
  const xs = [...new Set(sameZone.map((h) => h.local.x))].sort((a, b) => a - b);
  const ys = [...new Set(sameZone.map((h) => h.local.y))].sort((a, b) => a - b);
  hole.columnIndex = xs.indexOf(hole.local.x) + 1;
  hole.rowIndex = ys.indexOf(hole.local.y) + 1;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Summarise an axis of hole centres. The Illustrator-exported SVG stores most
 * coordinates with 3-decimal rounding, so a few steps are 7.199 or 7.201
 * instead of exactly 7.2. We report the nominal (median unit) pitch and the
 * largest deviation from the ideal grid built from that pitch.
 *
 * `maxStep` keeps intentionally larger jumps (the central gap, skipped rail
 * holes) out of the pitch estimate; the deviation is measured against the
 * nearest ideal grid position so sparse rail rows are handled correctly.
 */
function axisStats(values, { maxStep = Infinity } = {}) {
  const sorted = [...values].sort((a, b) => a - b);
  const steps = [];
  for (let i = 1; i < sorted.length; i += 1) {
    steps.push(sorted[i] - sorted[i - 1]);
  }
  const unitSteps = steps.filter((step) => step <= maxStep + 1e-6);
  const pitch = Number(median(unitSteps).toFixed(6));
  let maxDeviation = 0;
  for (const value of sorted) {
    const index = Math.round((value - sorted[0]) / pitch);
    const ideal = sorted[0] + index * pitch;
    maxDeviation = Math.max(maxDeviation, Math.abs(value - ideal));
  }
  return {
    min: sorted[0],
    max: sorted[sorted.length - 1],
    count: sorted.length,
    pitch,
    pitchDeviation: Number(maxDeviation.toFixed(6)),
    steps: [...new Set(steps.map((s) => Number(s.toFixed(6))))],
  };
}

const mainColumnStats = axisStats(mainColumns);
const mainRowStats = axisStats(
  mainRows.map((r) => main.find((h) => h.row === r).local.y),
  { maxStep: 8 }
);
const railStats = {};
for (const row of railRows) {
  const rowHoles = rails.filter((h) => h.row === row).sort((a, b) => a.local.x - b.local.x);
  const segments = [];
  for (const hole of rowHoles) {
    const last = segments[segments.length - 1];
    if (!last || last.bus !== hole.bus) {
      segments.push({ bus: hole.bus, holes: [hole] });
    } else {
      last.holes.push(hole);
    }
  }
  railStats[row] = {
    y: rowHoles[0].local.y,
    worldY: rowHoles[0].world.y,
    count: rowHoles.length,
    x: axisStats(rowHoles.map((h) => h.local.x), { maxStep: 8 }),
    segments: segments.map((s) => ({
      bus: s.bus,
      from: s.holes[0].id,
      to: s.holes[s.holes.length - 1].id,
      count: s.holes.length,
    })),
  };
}

const topRow = 'E';
const bottomRow = 'F';
const topY = main.find((h) => h.row === topRow && h.id === `${topRow}1`).local.y;
const bottomY = main.find((h) => h.row === bottomRow && h.id === `${bottomRow}1`).local.y;
const centralGap = {
  topRow,
  bottomRow,
  localTopY: topY,
  localBottomY: bottomY,
  localHeight: Number((bottomY - topY).toFixed(6)),
  worldTopY: toWorld({ x: 0, y: topY }).y,
  worldBottomY: toWorld({ x: 0, y: bottomY }).y,
  worldHeight: Number(((bottomY - topY) * scale).toFixed(6)),
};

const localPitch = mainColumnStats.pitch;
const gridExtent = {
  local: {
    left: mainColumnStats.min,
    right: mainColumnStats.max,
    top: mainRowStats.min,
    bottom: mainRowStats.max,
  },
  world: {
    left: toWorld({ x: mainColumnStats.min, y: 0 }).x,
    right: toWorld({ x: mainColumnStats.max, y: 0 }).x,
    top: toWorld({ x: 0, y: mainRowStats.min }).y,
    bottom: toWorld({ x: 0, y: mainRowStats.max }).y,
  },
};

const model = {
  source: 'breadboard.svg',
  fzp: 'breadboard.fzp',
  viewBox,
  placement,
  transform: { scale, offsetX, offsetY },
  board: {
    local: { x: 0, y: 0, w: viewBox.w, h: viewBox.h },
    world: {
      x: placement.x,
      y: placement.y,
      w: viewBox.w * scale,
      h: viewBox.h * scale,
    },
  },
  summary: {
    totalHoles: holes.length,
    mainHoles: main.length,
    railHoles: rails.length,
    mainRows: { count: mainRows.length, letters: mainRows },
    mainColumns: mainColumnStats,
    mainRowPitch: mainRowStats,
    localPitch,
    worldPitch: Number((localPitch * scale).toFixed(9)),
    gridExtent,
    railRows: railStats,
    centralGap,
  },
  holes,
};

fs.mkdirSync('src/data', { recursive: true });
fs.writeFileSync('src/data/breadboard-geometry.json', JSON.stringify(model, null, 2));

console.log('Breadboard geometry:');
console.log(`  total holes: ${holes.length}`);
console.log(`  main: ${main.length} (${mainRows.length} rows x ${mainColumns.length} columns)`);
console.log(`  rails: ${rails.length} (${railRows.length} rows)`);
console.log(`  local pitch: ${mainColumnStats.pitch} x ${mainRowStats.pitch} (dev <= ${Math.max(mainColumnStats.pitchDeviation, mainRowStats.pitchDeviation)})`);
console.log(`  central gap: ${topRow} y=${topY} -> ${bottomRow} y=${bottomY} (${centralGap.localHeight})`);
console.log(`  world pitch: ${(mainColumnStats.pitch * scale).toFixed(6)}`);
console.log(`  board world: ${model.board.world.w.toFixed(3)} x ${model.board.world.h.toFixed(3)}`);
console.log(`  transform: scale=${scale.toFixed(9)} offset=(${offsetX.toFixed(6)}, ${offsetY.toFixed(6)})`);
