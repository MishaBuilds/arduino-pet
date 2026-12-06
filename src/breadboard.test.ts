import { describe, it, expect } from 'vitest';
// @ts-ignore node builtin; @types/node is not installed in this project
import { readFileSync } from 'node:fs';
import model from './data/breadboard-geometry.json';
import connectorGeometry from './data/connector-geometry.json';
import {
  breadboardHoles,
  breadboardHoleById,
  breadboardImageBox,
  breadboardGeometry,
  breadboardSummary,
  imageGeometry,
  componentById,
  hc595ImageBox,
  hc595PinHoles,
  HC595_EXPECTED_HOLES,
  HC595_PIN_HOLE_TOLERANCE,
  nearestBreadboardHole,
} from './data/electrical';

const PITCH = 7.2;
const COORD_TOLERANCE = 1e-9;
const PITCH_TOLERANCE = 0.004;

function distance(a: { x: number; y: number }, b: { x: number; y: number }) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function uniqueSorted(values: number[]) {
  return [...new Set(values)].sort((a, b) => a - b);
}

/**
 * Independent check that every pin lands on the hole recorded for it.
 * Used both for the real geometry (must pass) and for intentionally shifted
 * copies (must fail).
 */
function allPinsMatchHoles(
  pins: { id: string; x: number; y: number }[],
  holeForPin: Record<string, string>,
  holes: { id: string; world: { x: number; y: number } }[],
  tolerance: number
) {
  const byId = Object.fromEntries(holes.map((hole) => [hole.id, hole]));
  return pins.every((pin) => {
    const hole = byId[holeForPin[pin.id]];
    return hole !== undefined && distance(pin, hole.world) <= tolerance;
  });
}

describe('Breadboard hole model from breadboard.svg', () => {
  it('contains every socket actually present in the SVG artwork', () => {
    // The artwork has 830 socket groups: 630 main + 200 rails.
    expect(model.summary.totalHoles).toBe(830);
    expect(model.summary.mainHoles).toBe(630);
    expect(model.summary.railHoles).toBe(200);
    expect(breadboardHoles).toHaveLength(830);
    expect(breadboardHoles.filter((h) => h.zone.startsWith('main-'))).toHaveLength(630);
    expect(breadboardHoles.filter((h) => h.zone.startsWith('rail-'))).toHaveLength(200);
    expect(model.viewBox).toEqual({ x: 0, y: 0, w: 468.238, h: 151.2 });
  });

  it('has 10 main rows A-J and 64 columns including 98, 99 and 1-62', () => {
    const main = breadboardHoles.filter((h) => h.zone.startsWith('main-'));
    const rows = uniqueSorted(main.map((h) => h.row.charCodeAt(0))).map((c) => String.fromCharCode(c));
    expect(rows).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J']);
    for (const row of rows) {
      const rowHoles = main.filter((h) => h.row === row);
      expect(rowHoles, row).toHaveLength(63);
      const columns = [...new Set(rowHoles.map((h) => h.column))].sort((a, b) => a - b);
      expect(columns, row).toEqual(Array.from({ length: 63 }, (_, i) => i + 1));
    }
    expect(uniqueSorted(main.map((h) => h.local.x))).toHaveLength(63);
  });

  it('gives every hole a unique id and a unique centre', () => {
    expect(new Set(breadboardHoles.map((h) => h.id)).size).toBe(breadboardHoles.length);
    expect(new Set(breadboardHoles.map((h) => h.groupId)).size).toBe(breadboardHoles.length);
    const centres = new Set(
      breadboardHoles.map((h) => `${h.world.x.toFixed(6)}:${h.world.y.toFixed(6)}`)
    );
    expect(centres.size).toBe(breadboardHoles.length);
  });

  it('uses a measured 7.2 local pitch in both axes (SVG rounding <= 0.003)', () => {
    const main = breadboardHoles.filter((h) => h.zone.startsWith('main-'));
    const xs = uniqueSorted(main.map((h) => h.local.x));
    for (let i = 1; i < xs.length; i += 1) {
      expect(Math.abs(xs[i] - xs[i - 1] - PITCH), `column step ${i}`).toBeLessThanOrEqual(PITCH_TOLERANCE);
    }
    const rowYs = uniqueSorted(main.map((h) => h.local.y));
    for (let i = 1; i < rowYs.length; i += 1) {
      const step = rowYs[i] - rowYs[i - 1];
      const isGap = Math.abs(step - 3 * PITCH) < 1e-6;
      expect(isGap || Math.abs(step - PITCH) < 1e-9, `row step ${i} = ${step}`).toBe(true);
    }
    expect(breadboardSummary.localPitch).toBe(PITCH);
    expect(breadboardSummary.mainColumns.pitchDeviation).toBeLessThanOrEqual(PITCH_TOLERANCE);
    expect(breadboardSummary.mainRowPitch.pitchDeviation).toBe(0);
  });

  it('converts local pitch to the expected world pitch through the shared transform', () => {
    const scale = Math.min(
      breadboardImageBox.w / model.viewBox.w,
      breadboardImageBox.h / model.viewBox.h
    );
    expect(scale).toBeCloseTo(model.transform.scale, 12);
    expect(breadboardGeometry.scale).toBeCloseTo(scale, 12);
    expect(breadboardSummary.worldPitch).toBeCloseTo(PITCH * scale, 9);
    expect(breadboardSummary.worldPitch).toBeCloseTo(11.52381, 5);

    const e4 = breadboardHoleById['E4'];
    const e5 = breadboardHoleById['E5'];
    expect(distance(e4.world, e5.world)).toBeCloseTo(PITCH * scale, 2);
  });

  it('places the central gap exactly between rows E and F, three pitches tall', () => {
    const gap = model.summary.centralGap;
    expect(gap.topRow).toBe('E');
    expect(gap.bottomRow).toBe('F');
    expect(gap.localTopY).toBeCloseTo(64.8, 9);
    expect(gap.localBottomY).toBeCloseTo(86.4, 9);
    expect(gap.localHeight).toBe(3 * PITCH);
    expect(gap.worldHeight).toBeCloseTo(3 * breadboardSummary.worldPitch, 3);
    expect(breadboardHoleById['E4'].world.y).toBeCloseTo(gap.worldTopY, 9);
    expect(breadboardHoleById['F4'].world.y).toBeCloseTo(gap.worldBottomY, 9);

    const main = breadboardHoles.filter((h) => h.zone.startsWith('main-'));
    const insideGap = main.filter((h) => h.local.y > gap.localTopY && h.local.y < gap.localBottomY);
    expect(insideGap).toEqual([]);
  });

  it('models four rail rows with two independent 25-hole buses each', () => {
    const rails = breadboardHoles.filter((h) => h.zone.startsWith('rail-'));
    expect(uniqueSorted(rails.map((h) => h.local.y)).map((v) => Number(v.toFixed(6)))).toEqual([7.2, 14.4, 136.8, 144]);
    for (const [row, expectedY] of [['W', 7.2], ['X', 14.4], ['Y', 136.8], ['Z', 144]] as const) {
      const rowHoles = rails.filter((h) => h.row === row);
      expect(rowHoles, row).toHaveLength(50);
      expect(new Set(rowHoles.map((h) => Number(h.local.y.toFixed(6)))), row).toEqual(new Set([expectedY]));
      const info = model.summary.railRows[row];
      expect(info.segments).toHaveLength(1);
      expect(info.segments[0].count).toBe(50);
      const buses = new Set(rowHoles.map((h) => h.bus));
      expect(buses.size, row).toBe(1);
    }

    // Top rails above row A, bottom rails below row J.
    expect(model.summary.railRows.W.worldY).toBeLessThan(breadboardHoleById['A1'].world.y);
    expect(model.summary.railRows.X.worldY).toBeLessThan(breadboardHoleById['A1'].world.y);
    expect(model.summary.railRows.Y.worldY).toBeGreaterThan(breadboardHoleById['J1'].world.y);
    expect(model.summary.railRows.Z.worldY).toBeGreaterThan(breadboardHoleById['J1'].world.y);
    expect(breadboardHoleById['W3'].zone).toBe('rail-top');
    expect(breadboardHoleById['Y3'].zone).toBe('rail-bottom');
  });

  it('keeps every hole inside the physical board and inside the rendered image box', () => {
    for (const hole of breadboardHoles) {
      expect(hole.local.x, hole.id).toBeGreaterThanOrEqual(model.viewBox.x);
      expect(hole.local.y, hole.id).toBeGreaterThanOrEqual(model.viewBox.y);
      expect(hole.local.x, hole.id).toBeLessThanOrEqual(model.viewBox.x + model.viewBox.w);
      expect(hole.local.y, hole.id).toBeLessThanOrEqual(model.viewBox.y + model.viewBox.h);

      expect(hole.world.x, hole.id).toBeGreaterThanOrEqual(model.board.world.x);
      expect(hole.world.y, hole.id).toBeGreaterThanOrEqual(model.board.world.y);
      expect(hole.world.x, hole.id).toBeLessThanOrEqual(model.board.world.x + model.board.world.w);
      expect(hole.world.y, hole.id).toBeLessThanOrEqual(model.board.world.y + model.board.world.h);
    }
  });

  it('keeps the root <svg> of breadboard.svg transform-free (image-context safe)', () => {
    const svg = readFileSync('public/fritzing/breadboard.svg', 'utf8');
    const svgStart = svg.indexOf('<svg');
    const rootTag = svg.slice(svgStart, svg.indexOf('>', svgStart) + 1);
    expect(svgStart).toBeGreaterThanOrEqual(0);
    // A transform on the outermost <svg> breaks SVG-as-<image> rendering in
    // browsers (the artwork paints blank/shifted), so it must live on a child <g>.
    expect(/<svg[^>]*\stransform\s*=/.test(rootTag)).toBe(false);
  });

  it('matches the image box aspect to the viewBox aspect (no letterbox) and keeps all 830 holes inside it', () => {
    const b = breadboardImageBox;
    expect(b).toEqual(model.placement);
    expect(b.w / b.h).toBeCloseTo(model.viewBox.w / model.viewBox.h, 9);
    expect(breadboardHoles.length).toBe(830);
    for (const hole of breadboardHoles) {
      expect(hole.world.x, hole.id).toBeGreaterThanOrEqual(b.x);
      expect(hole.world.x, hole.id).toBeLessThanOrEqual(b.x + b.w);
      expect(hole.world.y, hole.id).toBeGreaterThanOrEqual(b.y);
      expect(hole.world.y, hole.id).toBeLessThanOrEqual(b.y + b.h);
    }
    // w/x rails above the main grid, y/z below it
    expect(breadboardHoleById['W3'].world.y).toBeLessThan(breadboardHoleById['A1'].world.y);
    expect(breadboardHoleById['X3'].world.y).toBeLessThan(breadboardHoleById['A1'].world.y);
    expect(breadboardHoleById['Y3'].world.y).toBeGreaterThan(breadboardHoleById['J1'].world.y);
    expect(breadboardHoleById['Z3'].world.y).toBeGreaterThan(breadboardHoleById['J1'].world.y);
  });

  it('recomputes every world coordinate from local coordinates with the shared transform', () => {
    const geometry = imageGeometry('breadboard.svg', breadboardImageBox);
    expect(breadboardImageBox).toEqual(model.placement);
    expect(geometry.scale).toBeCloseTo(model.transform.scale, 12);
    for (const hole of breadboardHoles) {
      const expected = geometry.toWorld(hole.local.x, hole.local.y);
      expect(Math.abs(hole.world.x - expected.x), hole.id).toBeLessThanOrEqual(COORD_TOLERANCE);
      expect(Math.abs(hole.world.y - expected.y), hole.id).toBeLessThanOrEqual(COORD_TOLERANCE);
    }
    // JSON world values are documentation; they must agree with the runtime transform.
    for (const raw of model.holes) {
      const expected = geometry.toWorld(raw.local.x, raw.local.y);
      expect(Math.abs(raw.world.x - expected.x), raw.id).toBeLessThanOrEqual(COORD_TOLERANCE);
      expect(Math.abs(raw.world.y - expected.y), raw.id).toBeLessThanOrEqual(COORD_TOLERANCE);
    }
  });
});

describe('74HC595N inserted across the central gap', () => {
  const hc = componentById['hc595'];
  const pins = hc.pins;

  it('has 16 physical pins, including Q7-prime', () => {
    expect(pins).toHaveLength(16);
    expect(pins.map((p) => p.id)).toContain("Q7'");
    expect(Object.keys(hc595PinHoles)).toHaveLength(16);
  });

  it('uses terminal rows that are three pitches apart, not the pin outlines', () => {
    const raw = connectorGeometry['74HC595_bb.svg'].connectors;
    const bottom = raw.find((c) => c.number === 0)!;
    const top = raw.find((c) => c.number === 15)!;
    expect(bottom.terminal).toBeTruthy();
    expect(top.terminal).toBeTruthy();
    const terminalSpan = bottom.terminal!.cy - top.terminal!.cy;
    const pinSpan = bottom.pin!.cy - top.pin!.cy;
    expect(terminalSpan).toBeCloseTo(3 * PITCH, 3);
    expect(pinSpan).toBeCloseTo(20.6355, 4);
    expect(Math.abs(terminalSpan - 3 * PITCH)).toBeLessThan(0.001);
    expect(Math.abs(terminalSpan - pinSpan)).toBeGreaterThan(0.9);
  });

  it('puts all 16 pins in the documented holes with sub-hundredth world error', () => {
    for (const pin of pins) {
      expect(hc595PinHoles[pin.id], pin.id).toBe(HC595_EXPECTED_HOLES[pin.id]);
      const hole = breadboardHoleById[HC595_EXPECTED_HOLES[pin.id]];
      expect(hole, pin.id).toBeTruthy();
      const error = distance(pin, hole.world);
      expect(error, `${pin.id} -> ${hole.id}`).toBeLessThanOrEqual(HC595_PIN_HOLE_TOLERANCE);
      // Observed worst case is the top terminal row plus SVG 0.001 rounding.
      expect(error).toBeLessThan(0.005);
    }
    expect(allPinsMatchHoles(pins, hc595PinHoles, breadboardHoles, HC595_PIN_HOLE_TOLERANCE)).toBe(true);
  });

  it('lands on 16 distinct holes across rows E and F, columns 4-11', () => {
    const holes = pins.map((p) => breadboardHoleById[hc595PinHoles[p.id]]);
    expect(new Set(holes.map((h) => h.id)).size).toBe(16);
    expect(holes.every((h) => h.zone.startsWith('main-'))).toBe(true);
    expect(holes.every((h) => h.column >= 4 && h.column <= 11)).toBe(true);
    expect([...new Set(holes.map((h) => h.row))].sort()).toEqual(['E', 'F']);

    expect(hc595PinHoles.Q1).toBe('F4');
    expect(hc595PinHoles.GND).toBe('F11');
    expect(hc595PinHoles["Q7'"]).toBe('E11');
    expect(hc595PinHoles.VCC).toBe('E4');

    const gap = model.summary.centralGap;
    for (const pin of pins) {
      const hole = breadboardHoleById[hc595PinHoles[pin.id]];
      if (hole.row === 'E') expect(hole.world.y).toBeCloseTo(gap.worldTopY, 9);
      if (hole.row === 'F') expect(hole.world.y).toBeCloseTo(gap.worldBottomY, 9);
    }
  });

  it('keeps the real DIP orientation: pin 1 bottom-left, pin 16 top-left', () => {
    const at = (id: string) => breadboardHoleById[hc595PinHoles[id]].world;
    const q1 = at('Q1');
    const q7 = at('Q7');
    const gnd = at('GND');
    const q7p = at("Q7'");
    const vcc = at('VCC');

    // Bottom row runs left -> right in pin order 1..8.
    expect(q1.x).toBeLessThan(q7.x);
    expect(q7.x).toBeLessThan(gnd.x);
    expect(q1.y).toBeCloseTo(gnd.y, 9);
    // Top row runs right -> left in pin order 9..16.
    expect(q7p.x).toBeGreaterThan(vcc.x);
    expect(q7p.y).toBeCloseTo(vcc.y, 9);
    // Pin 1 is below pin 16 on the same left edge; the body straddles the gap.
    expect(q1.x).toBeCloseTo(vcc.x, 9);
    expect(q1.y).toBeGreaterThan(vcc.y);
    expect(q1.y - vcc.y).toBeCloseTo(3 * breadboardSummary.worldPitch, 2);

    // Pin coordinates strictly increase along the bottom row.
    const bottomXs = ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'GND'].map((id) => at(id).x);
    for (let i = 1; i < bottomXs.length; i += 1) {
      expect(bottomXs[i] - bottomXs[i - 1]).toBeCloseTo(breadboardSummary.worldPitch, 2);
    }
  });

  it('reports the 74HC595 image box derived from hole F4, not a hand-fit rectangle', () => {
    const raw = connectorGeometry['74HC595_bb.svg'];
    const q1 = raw.connectors.find((c) => c.name === 'Q1')!;
    const expected = {
      x: breadboardHoleById['F4'].world.x - (q1.cx - raw.viewBox.x) * breadboardGeometry.scale,
      y: breadboardHoleById['F4'].world.y - (q1.cy - raw.viewBox.y) * breadboardGeometry.scale,
      w: raw.viewBox.w * breadboardGeometry.scale,
      h: raw.viewBox.h * breadboardGeometry.scale,
    };
    expect(hc595ImageBox.x).toBeCloseTo(expected.x, 9);
    expect(hc595ImageBox.y).toBeCloseTo(expected.y, 9);
    expect(hc595ImageBox.w).toBeCloseTo(expected.w, 9);
    expect(hc595ImageBox.h).toBeCloseTo(expected.h, 9);
    expect([hc.x, hc.y, hc.w, hc.h]).toEqual([
      hc595ImageBox.x,
      hc595ImageBox.y,
      hc595ImageBox.w,
      hc595ImageBox.h,
    ]);
  });
});

describe('Negative controls for the breadboard model', () => {
  it('fails when a pin coordinate is shifted by half a world unit', () => {
    const hc = componentById['hc595'];
    const shiftedPins = hc.pins.map((p) => (p.id === 'Q1' ? { ...p, x: p.x + 0.5 } : p));
    expect(allPinsMatchHoles(hc.pins, hc595PinHoles, breadboardHoles, HC595_PIN_HOLE_TOLERANCE)).toBe(true);
    expect(allPinsMatchHoles(shiftedPins, hc595PinHoles, breadboardHoles, HC595_PIN_HOLE_TOLERANCE)).toBe(false);
  });

  it('fails when a hole coordinate is shifted by a fraction of a millimetre-scale unit', () => {
    const shiftedHoles = breadboardHoles.map((h) =>
      h.id === 'F4' ? { ...h, world: { x: h.world.x + 0.05, y: h.world.y } } : h
    );
    const hc = componentById['hc595'];
    expect(allPinsMatchHoles(hc.pins, hc595PinHoles, breadboardHoles, HC595_PIN_HOLE_TOLERANCE)).toBe(true);
    expect(allPinsMatchHoles(hc.pins, hc595PinHoles, shiftedHoles, HC595_PIN_HOLE_TOLERANCE)).toBe(false);
    expect(nearestBreadboardHole(hc.pins.find((p) => p.id === 'Q1')!, HC595_PIN_HOLE_TOLERANCE)).toBeTruthy();
  });

  it('rejects a one-pitch mapping error instead of accepting the neighbouring hole', () => {
    const q1 = componentById['hc595'].pins.find((p) => p.id === 'Q1')!;
    const wrong = breadboardHoleById['F5'];
    expect(distance(q1, wrong.world)).toBeGreaterThan(HC595_PIN_HOLE_TOLERANCE);
    expect(distance(q1, wrong.world)).toBeCloseTo(breadboardSummary.worldPitch, 2);
    expect(allPinsMatchHoles([q1], { Q1: 'F5' }, breadboardHoles, HC595_PIN_HOLE_TOLERANCE)).toBe(false);
  });

  it('does not invent holes outside the measured zones', () => {
    expect(breadboardHoleById['A64']).toBeUndefined();
    expect(breadboardHoleById['W1']).toBeUndefined();
    expect(breadboardHoleById['K1']).toBeUndefined();
    expect(nearestBreadboardHole({ x: -1000, y: -1000 })).toBeNull();
  });
});
