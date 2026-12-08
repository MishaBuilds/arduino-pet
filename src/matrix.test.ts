import { describe, it, expect } from 'vitest';
import {
  MATRIX_1588BS_PINOUT,
  MATRIX_LED_CURRENT_MA,
  MATRIX_WORST_CASE_ROW_CURRENT_MA,
  MATRIX_ARDUINO_PIN_LIMIT_MA,
  MATRIX_ARDUINO_ABSOLUTE_LIMIT_MA,
  MATRIX_HC595_PIN_LIMIT_MA,
  componentById,
} from './data/electrical';

describe('LED matrix 1588BS pinout and geometry', () => {
  it('has 16 documented physical pins', () => {
    expect(MATRIX_1588BS_PINOUT).toHaveLength(16);
    expect(new Set(MATRIX_1588BS_PINOUT.map((p) => p.physicalPin)).size).toBe(16);
    expect(new Set(MATRIX_1588BS_PINOUT.map((p) => p.connector)).size).toBe(16);
  });

  it('assigns each pin exactly one function', () => {
    for (const pin of MATRIX_1588BS_PINOUT) {
      expect(pin.logicalFunction).toBeTruthy();
      expect(['anode', 'cathode']).toContain(pin.type);
    }
    expect(MATRIX_1588BS_PINOUT.filter((p) => p.type === 'anode')).toHaveLength(8);
    expect(MATRIX_1588BS_PINOUT.filter((p) => p.type === 'cathode')).toHaveLength(8);
  });

  it('maps all 8 rows and 8 columns exactly once', () => {
    const rows = MATRIX_1588BS_PINOUT.filter((p) => p.type === 'anode').map((p) => p.row).sort((a, b) => a! - b!);
    const cols = MATRIX_1588BS_PINOUT.filter((p) => p.type === 'cathode').map((p) => p.column).sort((a, b) => a! - b!);
    expect(rows).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(cols).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('binds every pin to a finite real connector coordinate', () => {
    for (const pin of MATRIX_1588BS_PINOUT) {
      expect(Number.isFinite(pin.x)).toBe(true);
      expect(Number.isFinite(pin.y)).toBe(true);
    }
  });

  it('lays the package out as a DIP-16: pins 1-8 bottom, 9-16 top right-to-left', () => {
    const byPin = new Map(MATRIX_1588BS_PINOUT.map((p) => [p.physicalPin, p]));
    const ys = MATRIX_1588BS_PINOUT.map((p) => p.y);
    const midY = (Math.min(...ys) + Math.max(...ys)) / 2;
    for (let pin = 1; pin <= 8; pin += 1) {
      expect(byPin.get(pin)!.y).toBeGreaterThan(midY);
      expect(byPin.get(pin + 8)!.y).toBeLessThan(midY);
    }
    // Bottom edge: left to right. Top edge: right to left.
    for (let pin = 1; pin < 8; pin += 1) {
      expect(byPin.get(pin + 1)!.x).toBeGreaterThan(byPin.get(pin)!.x);
      expect(byPin.get(pin + 9)!.x).toBeLessThan(byPin.get(pin + 8)!.x);
    }
  });

  it('a 180° rotation swaps pin positions pairwise (1↔9 … 8↔16), not 17 - pin', () => {
    const byPin = new Map(MATRIX_1588BS_PINOUT.map((p) => [p.physicalPin, p]));
    const xs = MATRIX_1588BS_PINOUT.map((p) => p.x);
    const ys = MATRIX_1588BS_PINOUT.map((p) => p.y);
    const midX = (Math.min(...xs) + Math.max(...xs)) / 2;
    const midY = (Math.min(...ys) + Math.max(...ys)) / 2;

    // Rotating the package 180° about its centre lands every pin exactly on
    // its pairwise partner: 1 ↔ 9, 2 ↔ 10, …, 8 ↔ 16.
    for (const pin of MATRIX_1588BS_PINOUT) {
      const partner = byPin.get(pin.physicalPin <= 8 ? pin.physicalPin + 8 : pin.physicalPin - 8)!;
      expect(partner.x, `pin ${pin.physicalPin} ↔ ${partner.physicalPin}`).toBeCloseTo(2 * midX - pin.x, 6);
      expect(partner.y, `pin ${pin.physicalPin} ↔ ${partner.physicalPin}`).toBeCloseTo(2 * midY - pin.y, 6);
    }

    // 17 - pin is not that rotation: for pin 9 it points at pin 8, which stays
    // on the bottom edge — a mirror/fold of the package, not a 180° turn.
    expect(byPin.get(17 - 9)!.y).toBeCloseTo(byPin.get(1)!.y, 6);
    expect(byPin.get(17 - 9)!.y).not.toBeCloseTo(byPin.get(9)!.y, 6);
  });

  it('keeps the matrix component away from the 74HC595N body', () => {
    const m = componentById['matrix'];
    const u = componentById['hc595'];
    const overlapX = m.x < u.x + u.w && u.x < m.x + m.w;
    const overlapY = m.y < u.y + u.h && u.y < m.y + m.h;
    expect(overlapX && overlapY).toBe(false);
  });
});

describe('LED matrix electrical safety', () => {
  it('computes LED and worst-case row current', () => {
    expect(MATRIX_LED_CURRENT_MA).toBeCloseTo(3, 6);
    expect(MATRIX_WORST_CASE_ROW_CURRENT_MA).toBeCloseTo(24, 6);
  });

  it('direct rows: a face row (<= 6 LEDs) stays within the recommended GPIO current', () => {
    const faceRowCurrent = MATRIX_LED_CURRENT_MA * 6;
    expect(faceRowCurrent).toBeLessThanOrEqual(MATRIX_ARDUINO_PIN_LIMIT_MA);
    // A full 8-LED row is above the 20 mA recommended value, but below the
    // 40 mA absolute maximum. Firmware faces never light more than 6 per row.
    expect(MATRIX_WORST_CASE_ROW_CURRENT_MA).toBeGreaterThan(MATRIX_ARDUINO_PIN_LIMIT_MA);
    expect(MATRIX_WORST_CASE_ROW_CURRENT_MA).toBeLessThan(MATRIX_ARDUINO_ABSOLUTE_LIMIT_MA);
  });

  it('keeps each HC595 output within its recommended limit', () => {
    expect(MATRIX_LED_CURRENT_MA).toBeLessThanOrEqual(MATRIX_HC595_PIN_LIMIT_MA);
  });
});
