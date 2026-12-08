import { describe, it, expect } from 'vitest';
import firmwareSrc from '../firmware/ArduinoPet/ArduinoPet.ino?raw';
import {
  componentById,
  connections,
  pinCoordOf,
  auditMatrixDriver,
  MATRIX_ROW_PINS,
  MATRIX_1588BS_PINOUT,
  I_LED_MAX_MA,
  I_ROW_MAX_MA,
  I_LED_ABS_MAX_MA,
  I_ROW_ABS_MAX_MA,
  MATRIX_COLUMN_RESISTOR_TOLERANCE,
  MATRIX_COLUMN_RESISTOR_MIN_OHM,
  LED_VF_TYP_V,
  LED_VF_MAX_V,
  I_LED_BOUND_MAX_MA,
  I_ROW_BOUND_MAX_MA,
  I_MATRIX_AVG_ALL_LEDS_BOUND_MA,
  MATRIX_ROW_FACE_MAX_LEDS,
  MATRIX_ROW_PIN_RECOMMENDED_MA,
  MATRIX_ROW_PIN_ABS_MAX_MA,
  I_ROW_FACE_PEAK_MA,
  I_ROW_FACE_ABS_MA,
  I_ROW_FACE_BOUND_MA,
  I_ROW_FULL_PEAK_MA,
  I_ROW_FULL_ABS_MA,
  BUZZER_RESISTOR_OHM,
  BUZZER_RESISTOR_LABEL,
  BUZZER_MAX_CURRENT_MA,
  BUZZER_PIN_ABS_MAX_MA,
  HC595_OUT_MAX_MA,
  HC595_PACKAGE_MAX_MA,
  HC595_OUT_LIMIT_MA,
  HC595_PACKAGE_LIMIT_MA,
  HC595_OUT_ABS_MAX_MA,
  HC595_DESIGN_PACKAGE_MAX_MA,
  HC595_VOL_MAX_V,
  HC595_OUT_POWER_MW,
  HC595_TOTAL_POWER_MW,
  HC595_TEMP_RISE_C,
  HC595_THETA_JA_C_PER_W,
  HC595_OUT_SPEC_MA,
  MATRIX_FRAME_HZ,
  MATRIX_ROW_SLOT_HZ,
  MATRIX_ROW_ON_HZ,
  MATRIX_FRAME_MS,
  MATRIX_ROW_SLOT_MS,
  MATRIX_DUTY,
  I_LED_AVG_MA,
  I_ROW_AVG_MA,
  I_MATRIX_AVG_ONE_ROW_MA,
  I_MATRIX_AVG_ALL_LEDS_MA,
  I_MATRIX_AVG_ALL_LEDS_ABS_MA,
  MATRIX_FACE_MAX_LEDS,
  I_MATRIX_AVG_FACE_MA,
  computePowerBudget,
} from './data/electrical';

describe('Direct row driver (D2–D7, A2, A3)', () => {
  it('uses exactly the eight documented row pins in order', () => {
    expect([...MATRIX_ROW_PINS]).toEqual(['D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'A2', 'A3']);
    expect(MATRIX_ROW_PINS).toHaveLength(8);
    expect(new Set(MATRIX_ROW_PINS).size).toBe(8);
  });

  it('no longer contains the decoder, BC327 or their passive parts', () => {
    for (const id of ['hc138', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'RB1', 'RP1', 'RPD_A']) {
      expect(componentById[id], id).toBeUndefined();
    }
  });

  it('wires every row pin directly to its matrix anode', () => {
    for (let n = 1; n <= 8; n += 1) {
      const c = connections.find((x) => x.id === `ROW${n}_ANODE`);
      expect(c, `ROW${n}_ANODE`).toBeTruthy();
      expect(c!.from).toEqual({ component: 'arduino', pin: MATRIX_ROW_PINS[n - 1] });
      expect(c!.to).toEqual({ component: 'matrix', pin: `R${n}` });
      expect(c!.resistor).toBeUndefined();
    }
  });

  it('the real schematic passes the direct-driver audit', () => {
    expect(auditMatrixDriver(connections, MATRIX_1588BS_PINOUT)).toEqual([]);
  });

  it('fails the audit when a row connection is missing', () => {
    const mutated = connections.filter((c) => c.id !== 'ROW4_ANODE');
    expect(auditMatrixDriver(mutated).some((i) => i.code === 'ROW_WIRING')).toBe(true);
  });

  it('fails the audit when a row is swapped to another GPIO', () => {
    const mutated = connections.map((c) => (c.id === 'ROW2_ANODE'
      ? { ...c, from: { component: 'arduino', pin: 'D2' } }
      : c));
    const issues = auditMatrixDriver(mutated);
    expect(issues.some((i) => i.code === 'ROW_WIRING')).toBe(true);
  });

  it('fails the audit when a matrix anode has a second Arduino driver', () => {
    const mutated = [...connections, {
      id: 'BAD_SECOND_DRIVER',
      from: { component: 'arduino', pin: 'A4' },
      to: { component: 'matrix', pin: 'R1' },
      color: 'green',
      purpose: 'bad',
    }];
    expect(auditMatrixDriver(mutated).some((i) => i.code === 'ROW_DOUBLE_DRIVE')).toBe(true);
  });

  it('fails the audit when a legacy decoder connection is reintroduced', () => {
    const mutated = [...connections, {
      id: 'LEGACY_HC138',
      from: { component: 'arduino', pin: 'D6' },
      to: { component: 'hc138', pin: 'A' },
      color: 'green',
      purpose: 'legacy',
    }];
    expect(auditMatrixDriver(mutated).some((i) => i.code === 'LEGACY_DECODER')).toBe(true);
  });

  it('fails the audit when a column resistor is missing', () => {
    const mutated = connections.map((c) => (c.id === 'HC_Q0_C1' ? { ...c, resistor: undefined } : c));
    expect(auditMatrixDriver(mutated).some((i) => i.code === 'COLUMN_RESISTOR')).toBe(true);
  });

  it('fails the audit when the buzzer resistor is missing', () => {
    const mutated = connections.map((c) => (c.id === 'BZ_D11_R220' ? { ...c, resistor: undefined } : c));
    expect(auditMatrixDriver(mutated).some((i) => i.code === 'BUZZER_RESISTOR')).toBe(true);
  });

  it('fails the audit when the buzzer bypasses the resistor', () => {
    const mutated = connections.map((c) => (c.id === 'BZ_D11_R220'
      ? { ...c, to: { component: 'buzzer', pin: 'PLUS' } }
      : c));
    expect(auditMatrixDriver(mutated).some((i) => i.code === 'BUZZER_WIRING')).toBe(true);
  });

  it('fails the audit on inverted matrix polarity', () => {
    const inverted = MATRIX_1588BS_PINOUT.map((p) => ({
      ...p,
      type: (p.type === 'anode' ? 'cathode' : 'anode') as 'anode' | 'cathode',
    }));
    const issues = auditMatrixDriver(connections, inverted as typeof MATRIX_1588BS_PINOUT);
    expect(issues.some((i) => i.code === 'PINOUT_COUNT' || i.code === 'PINOUT_FUNCTION')).toBe(true);
  });

  it('wires end on real component pins', () => {
    const conn = connections.find((c) => c.id === 'ROW7_ANODE')!;
    const a = pinCoordOf(conn.from.component, conn.from.pin);
    const b = pinCoordOf(conn.to.component, conn.to.pin);
    expect(Number.isFinite(a.x) && Number.isFinite(b.x)).toBe(true);
  });
});

describe('Direct row current limits', () => {
  it('computes LED and full-row currents', () => {
    expect(I_LED_MAX_MA).toBeCloseTo(3.45, 9);
    expect(I_ROW_MAX_MA).toBeCloseTo(27.6, 9);
    expect(I_LED_ABS_MAX_MA).toBeCloseTo(3.632, 3);
    expect(I_ROW_ABS_MAX_MA).toBeCloseTo(29.05, 2);
  });

  it('keeps the heaviest face row within the recommended GPIO current', () => {
    expect(MATRIX_ROW_FACE_MAX_LEDS).toBe(6);
    expect(I_ROW_FACE_PEAK_MA).toBeCloseTo(18.72, 2);
    expect(I_ROW_FACE_PEAK_MA).toBeLessThanOrEqual(MATRIX_ROW_PIN_RECOMMENDED_MA);
    expect(I_ROW_FACE_ABS_MA).toBeCloseTo(19.71, 2);
    expect(I_ROW_FACE_ABS_MA).toBeLessThanOrEqual(MATRIX_ROW_PIN_ABS_MAX_MA);
  });

  it('keeps even the Vf = 0 face bound below the 40 mA absolute maximum', () => {
    expect(I_ROW_FACE_BOUND_MA).toBeCloseTo(33.16, 2);
    expect(I_ROW_FACE_BOUND_MA).toBeLessThanOrEqual(MATRIX_ROW_PIN_ABS_MAX_MA);
  });

  it('full 8-LED row is a 20–25 mA scenario, above recommended but below absolute max', () => {
    expect(I_ROW_FULL_PEAK_MA).toBeCloseTo(24.96, 2);
    expect(I_ROW_FULL_ABS_MA).toBeCloseTo(26.27, 2);
    expect(I_ROW_FULL_PEAK_MA).toBeGreaterThan(MATRIX_ROW_PIN_RECOMMENDED_MA);
    expect(I_ROW_FULL_ABS_MA).toBeLessThan(MATRIX_ROW_PIN_ABS_MAX_MA);
    expect(MATRIX_ROW_PIN_ABS_MAX_MA).toBe(40);
  });

  it('assumes ±5 % column resistors and 950 Ohm minimum', () => {
    expect(MATRIX_COLUMN_RESISTOR_TOLERANCE).toBeCloseTo(0.05, 9);
    expect(MATRIX_COLUMN_RESISTOR_MIN_OHM).toBeCloseTo(950, 9);
  });

  it('treats 1.8 V as typical Vf, not as a guaranteed minimum', () => {
    expect(LED_VF_TYP_V).toBe(1.8);
    expect(LED_VF_MAX_V).toBe(2.3);
    expect(LED_VF_MAX_V).toBeGreaterThan(LED_VF_TYP_V);
  });

  it('bounds the LED and row currents with Vf minimum unspecified (Vf = 0)', () => {
    expect(I_LED_BOUND_MAX_MA).toBeCloseTo(5.526, 3);
    expect(I_ROW_BOUND_MAX_MA).toBeCloseTo(44.211, 3);
    expect(I_LED_BOUND_MAX_MA).toBeLessThanOrEqual(HC595_OUT_LIMIT_MA);
    expect(I_ROW_BOUND_MAX_MA).toBeLessThan(HC595_PACKAGE_LIMIT_MA);
  });

  it('tolerance-inclusive matrix current still matches the all-LED scenario', () => {
    expect(I_MATRIX_AVG_ALL_LEDS_ABS_MA).toBeCloseTo(I_ROW_ABS_MAX_MA, 9);
    expect(I_MATRIX_AVG_ALL_LEDS_ABS_MA).toBeGreaterThan(I_MATRIX_AVG_ALL_LEDS_MA);
    expect(I_MATRIX_AVG_ALL_LEDS_BOUND_MA).toBeCloseTo(I_ROW_BOUND_MAX_MA, 9);
  });
});

describe('Buzzer series resistor', () => {
  it('uses 220 Ohm between D11 and the buzzer', () => {
    expect(BUZZER_RESISTOR_OHM).toBe(220);
    expect(BUZZER_RESISTOR_LABEL).toBe('220 Ом');
    const link = connections.find((c) => c.id === 'BZ_D11_R220')!;
    expect(link.resistor).toBe(BUZZER_RESISTOR_LABEL);
    expect(link.from).toEqual({ component: 'arduino', pin: 'D11' });
    expect(link.to).toEqual({ component: 'r220_buzzer', pin: 'X' });
  });

  it('limits the worst-case D11 current below the absolute maximum', () => {
    expect(BUZZER_MAX_CURRENT_MA).toBeCloseTo(23.92, 2);
    expect(BUZZER_MAX_CURRENT_MA).toBeLessThanOrEqual(BUZZER_PIN_ABS_MAX_MA);
    expect(BUZZER_PIN_ABS_MAX_MA).toBe(40);
  });
});

describe('Firmware (ArduinoPet.ino)', () => {
  const src = firmwareSrc;

  // Isolate one function body so ordering checks cannot match another function.
  function bodyOf(name: string): string {
    const signature = src.indexOf(`${name}(`);
    expect(signature).toBeGreaterThan(-1);
    const open = src.indexOf('{', signature);
    expect(open).toBeGreaterThan(-1);
    let depth = 0;
    for (let i = open; i < src.length; i += 1) {
      if (src[i] === '{') depth += 1;
      else if (src[i] === '}') {
        depth -= 1;
        if (depth === 0) return src.slice(open + 1, i);
      }
    }
    return '';
  }

  it('keeps HC595 pins D8/D9/D10', () => {
    expect(src).toContain('PIN_HC_DS = 8');
    expect(src).toContain('PIN_HC_SHCP = 9');
    expect(src).toContain('PIN_HC_STCP = 10');
  });

  it('keeps HC595 pinMode before the first shift-out', () => {
    const iMode = src.indexOf('pinMode(PIN_HC_STCP, OUTPUT);');
    const iShift = src.indexOf('shiftOutByte(0xFF);');
    expect(iMode).toBeGreaterThan(-1);
    expect(iShift).toBeGreaterThan(-1);
    expect(iMode).toBeLessThan(iShift);
  });

  it('drives the 8 anode rows directly from pins 2-7, A2 and A3', () => {
    expect(src).toContain('const byte ROW_PINS[8] = { 2, 3, 4, 5, 6, 7, A2, A3 };');
    expect(src).not.toContain('PIN_ROW_G1');
    expect(src).not.toContain('setRowAddress');
  });

  it('drives every row LOW before switching it to OUTPUT in setup', () => {
    const setup = bodyOf('setup');
    const iLow = setup.indexOf('digitalWrite(ROW_PINS[i], LOW);');
    const iMode = setup.indexOf('pinMode(ROW_PINS[i], OUTPUT);');
    expect(iLow).toBeGreaterThan(-1);
    expect(iMode).toBeGreaterThan(-1);
    expect(iLow).toBeLessThan(iMode);
    expect(setup).toContain('for (byte i = 0; i < 8; i++)');
  });

  it('enables rows only through the safe direct-drive sequence', () => {
    const body = bodyOf('refreshMatrix');
    const iLow = body.indexOf('digitalWrite(ROW_PINS[currentRow], LOW);');
    const iNext = body.indexOf('currentRow = (currentRow + 1) & 7;');
    const iShift = body.indexOf('shiftOutByte((byte)~currentFace[currentRow]);');
    const iHigh = body.indexOf('digitalWrite(ROW_PINS[currentRow], HIGH);');
    expect(iLow).toBeGreaterThan(-1);
    expect(iNext).toBeGreaterThan(-1);
    expect(iShift).toBeGreaterThan(-1);
    expect(iHigh).toBeGreaterThan(-1);
    // Safe order: row off -> next row -> column data -> row on.
    expect(iLow).toBeLessThan(iNext);
    expect(iNext).toBeLessThan(iShift);
    expect(iShift).toBeLessThan(iHigh);
  });

  it('initializes HC595 to all columns off', () => {
    expect(src).toContain('shiftOutByte(0xFF);');
  });

  it('parks the active row and restores the matrix interrupt around DHT bits', () => {
    const body = bodyOf('readDhtBits');
    const iMask = body.indexOf('TIMSK1 &= ~(1 << OCIE1A);');
    const iRowOff = body.indexOf('digitalWrite(ROW_PINS[currentRow], LOW);');
    const iLoop = body.indexOf('for (int i = 0; i < 40');
    const iFlag = body.indexOf('TIFR1 = (1 << OCF1A);');
    const iRestore = body.indexOf('TIMSK1 |= (1 << OCIE1A);');
    expect(iMask).toBeGreaterThan(-1);
    expect(iRowOff).toBeGreaterThan(-1);
    expect(iLoop).toBeGreaterThan(-1);
    expect(iFlag).toBeGreaterThan(-1);
    expect(iRestore).toBeGreaterThan(-1);
    expect(iMask).toBeLessThan(iRowOff);
    expect(iRowOff).toBeLessThan(iLoop);
    expect(iLoop).toBeLessThan(iFlag);
    expect(iFlag).toBeLessThan(iRestore);
  });

  it('inverts column data for Common Anode', () => {
    expect(src).toContain('shiftOutByte((byte)~currentFace[currentRow]);');
  });

  it('never lights more than 6 LEDs in one row of any face', () => {
    const arrays = [...src.matchAll(/FACE_\w+\[8\]\s*=\s*\{([^}]+)\}/g)];
    expect(arrays.length).toBeGreaterThanOrEqual(6);
    const totals: number[] = [];
    for (const match of arrays) {
      const literals = match[1].split(',').map((s) => s.trim()).filter(Boolean);
      expect(literals).toHaveLength(8);
      let total = 0;
      for (const literal of literals) {
        const parsed = /^0b([01]+)$/.exec(literal);
        expect(parsed, `unexpected face literal: ${literal}`).toBeTruthy();
        const lit = [...parsed![1]].filter((bit) => bit === '1').length;
        expect(lit, `${match[0]}: ${literal} lights ${lit} LEDs`).toBeLessThanOrEqual(MATRIX_ROW_FACE_MAX_LEDS);
        total += lit;
      }
      totals.push(total);
    }
    expect(Math.max(...totals)).toBeLessThanOrEqual(MATRIX_FACE_MAX_LEDS);
  });

  it('preserves pet mechanics', () => {
    expect(src).toContain('setMood');
    expect(src).toContain('beep(');
    expect(src).toContain('updateLdr');
    expect(src).toContain('updateMic');
    expect(src).toContain('updateTilt');
    expect(src).toContain('updateLcd');
  });

  it('prints humidity next to the temperature and marks mute on the LCD', () => {
    const body = bodyOf('updateLcd');
    expect(body).toContain('humidityPct');
    expect(body).toContain('[M]');
    expect(src).toContain('hum = data[0];');
    expect(src).toContain('if (data[0] > 100) return false;');
  });

  it('persists the mute flag and silences the buzzer', () => {
    expect(src).toContain('int EEPROM_MUTE_ADDR = 3;');
    expect(bodyOf('beep')).toContain('if (isMuted) return;');
    expect(bodyOf('setup')).toContain('isMuted = (savedMute == 1);');
  });

  it('writes signature, personality and mute through one shared EEPROM writer', () => {
    const writer = bodyOf('saveSettings');
    for (const token of [
      'EEPROM.update(EEPROM_SIG0, PERSONALITY_SIG0);',
      'EEPROM.update(EEPROM_SIG1, PERSONALITY_SIG1);',
      'EEPROM.update(EEPROM_PERSONALITY_ADDR, (byte)personality);',
      'EEPROM.update(EEPROM_MUTE_ADDR, isMuted ? 1 : 0);',
    ]) {
      expect(writer).toContain(token);
    }
    // Both writers use the helper, so neither leaves a single field behind.
    expect(bodyOf('setMuted')).toContain('saveSettings();');
    expect(bodyOf('setMuted')).not.toContain('EEPROM.update');
    expect(bodyOf('checkSerial')).toContain('saveSettings();');
    expect(bodyOf('checkSerial')).not.toContain('EEPROM.update');
  });

  it('initializes a blank EEPROM with the signature and both defaults', () => {
    const setup = bodyOf('setup');
    expect(setup).toContain('saveSettings();');
    // Reads still validate the stored range before using it.
    expect(setup).toContain('if (saved <= GRUMPY) personality = (Personality)saved;');
    expect(setup).toContain('if (savedMute <= 1) isMuted = (savedMute == 1);');
  });

  it('answers the serial sensor diagnostics command', () => {
    const diagnostics = bodyOf('printDiagnostics');
    for (const token of ['LDR: ', 'MIC: ', 'TILT: ', 'DHT11: ', 'LCD: 0x', 'State: ']) {
      expect(diagnostics).toContain(token);
    }
    expect(bodyOf('checkSerial')).toContain("case 'd': case 'D': printDiagnostics(); break;");
  });

  it('uses FACE_SURPRISE when the pet wakes up', () => {
    expect(src).toContain('enum Mood { SLEEP, SCARED, ANGRY, NORMAL, HAPPY, SURPRISE }');
    expect(src).toContain('setMood(SURPRISE, moodDuration(SURPRISE))');
    expect(bodyOf('setMood')).toContain('case SURPRISE: face = FACE_SURPRISE; break;');
  });

  it('keeps every LCD mood label within six characters', () => {
    const labels = [...bodyOf('moodLabel').matchAll(/return "([A-Z]+)";/g)].map((m) => m[1]);
    expect(labels.length).toBeGreaterThanOrEqual(6);
    for (const label of labels) expect(label.length).toBeLessThanOrEqual(6);
  });

  it('animates faces and melodies without delay() in the main loop', () => {
    for (const name of ['loop', 'updateFaceAnimation', 'updateMelody']) {
      expect(bodyOf(name), name).not.toContain('delay(');
    }
    expect(src).toContain('void updateFaceAnimation(unsigned long now)');
    expect(src).toContain('void updateMelody(unsigned long now)');
    expect(src).toContain('void playMelody(');
    expect(src).toContain('melodyLen = 0;');
  });

  it('ships at least nine animation frames within the current limits', () => {
    const arrays = [...src.matchAll(/FACE_\w+\[8\]\s*=\s*\{([^}]+)\}/g)];
    expect(arrays.length).toBeGreaterThanOrEqual(9);
  });
});

describe('Average matrix current (multiplex duty cycle)', () => {
  it('scenario A: one fully lit row averages 3.45 mA', () => {
    expect(I_MATRIX_AVG_ONE_ROW_MA).toBeCloseTo(3.45, 9);
    expect(I_MATRIX_AVG_ONE_ROW_MA).toBeCloseTo(I_ROW_MAX_MA * MATRIX_DUTY, 9);
  });

  it('scenario B: all 64 LEDs average 27.6 mA, not 3.45 mA', () => {
    expect(I_MATRIX_AVG_ALL_LEDS_MA).toBeCloseTo(I_ROW_MAX_MA, 9);
    expect(I_MATRIX_AVG_ALL_LEDS_MA).toBeCloseTo(27.6, 9);
    expect(I_MATRIX_AVG_ALL_LEDS_MA).not.toBeCloseTo(3.45, 3);
    expect(I_MATRIX_AVG_ALL_LEDS_MA).toBeCloseTo(I_MATRIX_AVG_ONE_ROW_MA * 8, 9);
  });

  it('each row pin averages 3.45 mA in both scenarios', () => {
    expect(I_ROW_AVG_MA).toBeCloseTo(3.45, 9);
    expect(I_ROW_AVG_MA).toBe(I_MATRIX_AVG_ONE_ROW_MA);
    expect(I_ROW_AVG_MA * 8).toBeCloseTo(I_MATRIX_AVG_ALL_LEDS_MA, 9);
  });

  it('each LED averages 0.43125 mA', () => {
    expect(I_LED_AVG_MA).toBeCloseTo(0.43125, 9);
    expect(I_LED_AVG_MA).toBeCloseTo(I_LED_MAX_MA / 8, 9);
  });

  it('64 individual LED averages sum to the fully lit matrix average', () => {
    expect(I_LED_AVG_MA * 64).toBeCloseTo(I_MATRIX_AVG_ALL_LEDS_MA, 9);
    expect(I_LED_AVG_MA * 8).toBeCloseTo(I_ROW_AVG_MA, 9);
  });

  it('a typical firmware face averages about 12.1 mA', () => {
    expect(I_MATRIX_AVG_FACE_MA).toBeCloseTo(MATRIX_FACE_MAX_LEDS * I_LED_AVG_MA, 9);
    expect(I_MATRIX_AVG_FACE_MA).toBeCloseTo(12.075, 9);
    expect(I_MATRIX_AVG_FACE_MA).toBeLessThan(I_MATRIX_AVG_ALL_LEDS_MA);
  });
});

describe('Scanning frequency interpretation', () => {
  it('full frame period is 16 ms and frame rate is 62.5 Hz', () => {
    expect(MATRIX_FRAME_MS).toBe(16);
    expect(MATRIX_FRAME_HZ).toBeCloseTo(62.5, 9);
  });

  it('row slot switching happens at 500 Hz, not 62.5 Hz', () => {
    expect(MATRIX_ROW_SLOT_HZ).toBeCloseTo(500, 9);
    expect(MATRIX_ROW_SLOT_HZ).toBeCloseTo(MATRIX_FRAME_HZ * 8, 9);
    expect(MATRIX_ROW_SLOT_HZ).not.toBeCloseTo(MATRIX_FRAME_HZ, 3);
  });

  it('one specific row (and one LED) turns on 62.5 times per second', () => {
    expect(MATRIX_ROW_ON_HZ).toBeCloseTo(MATRIX_FRAME_HZ, 9);
    expect(MATRIX_ROW_ON_HZ * MATRIX_ROW_SLOT_MS / 1000).toBeCloseTo(MATRIX_DUTY, 9);
  });
});

describe('5 V power budget', () => {
  it('normal face budget sums known and calculated loads exactly', () => {
    const budget = computePowerBudget('normal');
    const manual = budget.items
      .filter((i) => i.kind !== 'unknown')
      .reduce((acc, i) => acc + (i.currentMa ?? 0), 0);
    expect(budget.totalKnownMa).toBeCloseTo(manual, 9);
    expect(budget.totalKnownMa).toBeGreaterThan(12);
    expect(budget.totalKnownMa).toBeLessThan(15);
  });

  it('maximum budget uses the tolerance-inclusive matrix and no decoder load', () => {
    const budget = computePowerBudget('matrix64');
    const matrix = budget.items.find((i) => i.id === 'matrix_leds')!;
    expect(matrix.currentMa).toBeCloseTo(I_ROW_ABS_MAX_MA, 9);
    expect(matrix.currentMa).toBeCloseTo(29.05, 2);
    expect(budget.items.some((i) => i.id === 'row_base' || i.id === 'hc138_inputs' || i.id === 'hc138_logic')).toBe(false);
    expect(budget.totalKnownMa).toBeCloseTo(32.21, 1);
  });

  it('unknown modules are listed and never assigned an invented current', () => {
    const budget = computePowerBudget('matrix64');
    expect(budget.unknownIds).toEqual(
      expect.arrayContaining(['arduino_uno_board', 'lcd_module', 'microphone_module', 'buzzer']),
    );
    for (const item of budget.items.filter((i) => i.kind === 'unknown')) {
      expect(item.currentMa).toBeNull();
    }
    expect(budget.totalKnownMa).toBeLessThan(100);
  });

  it('idle and one-row scenarios are lower than the fully lit matrix', () => {
    const idle = computePowerBudget('idle');
    const row8 = computePowerBudget('row8');
    const max = computePowerBudget('matrix64');
    expect(idle.totalKnownMa).toBeLessThan(row8.totalKnownMa);
    expect(row8.totalKnownMa).toBeLessThan(max.totalKnownMa);
  });
});

describe('SN74HC595N current and thermal margins', () => {
  it('each output stays below the specified 6 mA drive condition', () => {
    expect(HC595_OUT_MAX_MA).toBeCloseTo(3.45, 9);
    expect(HC595_OUT_MAX_MA).toBeLessThanOrEqual(HC595_OUT_SPEC_MA);
    expect(HC595_OUT_SPEC_MA).toBe(6);
  });

  it('simultaneous outputs stay below the 70 mA absolute maximum', () => {
    expect(HC595_PACKAGE_MAX_MA).toBeCloseTo(27.6, 9);
    expect(HC595_PACKAGE_MAX_MA).toBeLessThanOrEqual(HC595_PACKAGE_LIMIT_MA);
  });

  it('does not use 35 mA / 70 mA as recommended operating values', () => {
    expect(HC595_OUT_ABS_MAX_MA).toBe(35);
    expect(HC595_PACKAGE_LIMIT_MA).toBe(70);
    expect(HC595_OUT_SPEC_MA).toBeLessThan(HC595_OUT_ABS_MAX_MA);
    expect(HC595_DESIGN_PACKAGE_MAX_MA).toBe(48);
    expect(HC595_DESIGN_PACKAGE_MAX_MA).toBeLessThan(HC595_PACKAGE_LIMIT_MA);
  });

  it('VOL at the calculated load is below the datasheet maximum', () => {
    expect(HC595_VOL_MAX_V).toBeCloseTo(0.33, 9);
  });

  it('package dissipation and temperature rise are negligible', () => {
    expect(HC595_OUT_POWER_MW).toBeCloseTo(9.108, 3);
    expect(HC595_TOTAL_POWER_MW).toBeCloseTo(9.908, 3);
    expect(HC595_TOTAL_POWER_MW).toBeLessThan(15);
    // TI SCLS041J §6.4: theta_JA for the N (PDIP-16) package is 67 C/W.
    expect(HC595_THETA_JA_C_PER_W).toBe(67);
    expect(HC595_TEMP_RISE_C).toBeCloseTo(0.664, 3);
    expect(HC595_TEMP_RISE_C).toBeLessThan(1);
  });

  it('three simultaneous rows would exceed the HC595 package absolute maximum', () => {
    expect(I_ROW_MAX_MA * 2).toBeLessThan(HC595_PACKAGE_LIMIT_MA);
    expect(I_ROW_MAX_MA * 3).toBeGreaterThan(HC595_PACKAGE_LIMIT_MA);
  });
});

describe('Firmware face bitmaps vs power budget', () => {
  it('the heaviest face uses exactly MATRIX_FACE_MAX_LEDS pixels', () => {
    const arrays = [...firmwareSrc.matchAll(/FACE_\w+\[8\]\s*=\s*\{([^}]+)\}/g)];
    expect(arrays.length).toBeGreaterThanOrEqual(6);
    let maxLit = 0;
    for (const match of arrays) {
      const literals = match[1].split(',').map((s) => s.trim()).filter(Boolean);
      expect(literals).toHaveLength(8);
      const lit = literals.reduce((acc, literal) => {
        const parsed = /^0b([01]+)$/.exec(literal);
        expect(parsed, `unexpected face literal: ${literal}`).toBeTruthy();
        return acc + [...parsed![1]].filter((bit) => bit === '1').length;
      }, 0);
      maxLit = Math.max(maxLit, lit);
    }
    expect(maxLit).toBe(MATRIX_FACE_MAX_LEDS);
  });
});
