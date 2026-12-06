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
