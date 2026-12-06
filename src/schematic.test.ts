import { describe, it, expect } from 'vitest';
import {
  connections,
  components,
  arduinoPins,
  assemblySteps,
  pinMap,
  MATRIX_ROW_PINS,
  arduinoImageBox,
  componentBounds,
  boxesOverlap,
  wireRoutes,
  WIRE_LANE_SPACING,
  pinCoordOf,
  breadboardHoleById,
  nearestBreadboardHole,
  onBoardPinHoles,
  ON_BOARD_COMPONENTS,
  RAIL_PLUS_ROWS,
  RAIL_MINUS_ROWS,
  hc595PinHoles,
  breadboardModel,
} from './data/electrical';

describe('electrical schema', () => {
  it('has unique connection ids', () => {
    const ids = connections.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('every connection endpoint resolves', () => {
    for (const c of connections) {
      const fromComp = c.from.component === 'arduino' ? null : components.find((x) => x.id === c.from.component);
      if (c.from.component !== 'arduino') expect(fromComp).toBeTruthy();
      const toComp = c.to.component === 'arduino' ? null : components.find((x) => x.id === c.to.component);
      if (c.to.component !== 'arduino') expect(toComp).toBeTruthy();
      if (c.from.component === 'arduino') expect(arduinoPins.find((p) => p.id === c.from.pin)).toBeTruthy();
      if (c.to.component === 'arduino') expect(arduinoPins.find((p) => p.id === c.to.pin)).toBeTruthy();
    }
  });

  it('no duplicate assignment of arduino pins to incompatible roles', () => {
    const used = new Map<string, string[]>();
    for (const c of connections) {
      if (c.from.component === 'arduino') {
        used.set(c.from.pin, [...(used.get(c.from.pin) || []), c.id]);
      }
      if (c.to.component === 'arduino') {
        used.set(c.to.pin, [...(used.get(c.to.pin) || []), c.id]);
      }
    }
    // power pins may be reused; signal pins must not have conflicting purposes
    for (const [pin, ids] of used) {
      if (pin === '5V' || pin === 'GND') continue;
      // allow same pin in pull-up chain? none; each signal pin should appear in at most 2 connections (in/out) but not more than 3
      expect(ids.length).toBeLessThanOrEqual(3);
    }
  });

  it('every component has a positive render box', () => {
    for (const c of components) {
      expect(c.w, `${c.id} width`).toBeGreaterThan(0);
      expect(c.h, `${c.id} height`).toBeGreaterThan(0);
    }
  });

  it('matrix columns have resistors', () => {
    const colConns = connections.filter((c) => c.id.startsWith('HC_Q'));
    for (const c of colConns) expect(c.resistor).toBe('1 кОм');
  });

  it('assembly steps reference existing connections', () => {
    const ids = new Set(connections.map((c) => c.id));
    for (const s of assemblySteps) {
      for (const cid of s.connectionIds) expect(ids.has(cid)).toBe(true);
    }
  });

  it('pinMap matches firmware expectations', () => {
    expect(pinMap.LDR).toBe('A0');
    expect(pinMap.MIC).toBe('A1');
    expect(pinMap.MATRIX_ROWS).toEqual([...MATRIX_ROW_PINS]);
    expect(pinMap.MATRIX_ROWS).toEqual(['D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'A2', 'A3']);
    expect(pinMap.HC595_DATA).toBe('D8');
    expect(pinMap.HC595_CLOCK).toBe('D9');
    expect(pinMap.HC595_LATCH).toBe('D10');
    expect(pinMap.BUZZER).toBe('D11');
    expect(pinMap.DHT11).toBe('D12');
    expect(pinMap.TILT).toBe('D13');
    expect(pinMap.LCD_SDA).toBe('A4');
    expect(pinMap.LCD_SCL).toBe('A5');
  });

  it('the matrix rows are driven directly from the eight documented GPIOs', () => {
    const directRows = connections.filter(
      (c) => c.from.component === 'arduino' && c.to.component === 'matrix' && /^R\d+$/.test(c.to.pin),
    );
    expect(directRows).toHaveLength(8);
    expect(directRows.map((c) => c.from.pin)).toEqual([...MATRIX_ROW_PINS]);
    expect(directRows.map((c) => c.to.pin)).toEqual(['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8']);
  });
});

describe('schematic layout', () => {
  const MIN_GAP = 12;
  // External parts stay beside the board: arduino (left), matrix and lcd
  // (right), mic (below). Everything else is mounted on the breadboard.
  const external = components.filter((c) => ['matrix', 'lcd', 'mic'].includes(c.id));
  const onBoard = components.filter((c) => ON_BOARD_COMPONENTS.includes(c.id));

  it('keeps every external component separated from the board and each other by at least 12 px', () => {
    const breadboard = componentBounds(components.find((c) => c.id === 'breadboard')!);
    const arduinoBox = { ...arduinoImageBox };
    for (const component of external) {
      expect(
        boxesOverlap(breadboard, componentBounds(component), MIN_GAP),
        `breadboard overlaps ${component.id}`,
      ).toBe(false);
      expect(
        boxesOverlap(arduinoBox, componentBounds(component), MIN_GAP),
        `Arduino overlaps ${component.id}`,
      ).toBe(false);
    }
    for (let i = 0; i < external.length; i += 1) {
      for (let j = i + 1; j < external.length; j += 1) {
        expect(
          boxesOverlap(componentBounds(external[i]), componentBounds(external[j]), MIN_GAP),
          `${external[i].id} overlaps ${external[j].id}`,
        ).toBe(false);
      }
    }
  });

  it('keeps the 74HC595N inside the breadboard footprint', () => {
    const breadboard = componentBounds(components.find((c) => c.id === 'breadboard')!);
    const hc = componentBounds(components.find((c) => c.id === 'hc595')!);
    expect(hc.x).toBeGreaterThanOrEqual(breadboard.x);
    expect(hc.y).toBeGreaterThanOrEqual(breadboard.y);
    expect(hc.x + hc.w).toBeLessThanOrEqual(breadboard.x + breadboard.w);
    expect(hc.y + hc.h).toBeLessThanOrEqual(breadboard.y + breadboard.h);
  });

  it('seats every on-board pin exactly on its real breadboard hole (<= 1.5 px)', () => {
    for (const comp of onBoard) {
      if (comp.id === 'hc595') continue; // covered by breadboard.test.ts
      for (const pin of comp.pins) {
        const expectedHole = onBoardPinHoles[comp.id][pin.id];
        expect(expectedHole, `${comp.id}.${pin.id}`).toBeTruthy();
        const hole = breadboardHoleById[expectedHole];
        const dist = Math.hypot(pin.x - hole.world.x, pin.y - hole.world.y);
        expect(dist, `${comp.id}.${pin.id} -> ${expectedHole}`).toBeLessThanOrEqual(1.5);
        const near = nearestBreadboardHole(pin, 1.5);
        expect(near?.hole.id, `${comp.id}.${pin.id} nearest`).toBe(expectedHole);
      }
    }
  });

  it('never shorts two pins of one on-board part into the same 5-hole strip', () => {
    // A 5-hole strip is one column within one zone (main-top a..e / main-bottom f..j).
    const stripOf = (holeId: string) => {
      const h = breadboardHoleById[holeId];
      return `${h.zone}:${h.column}`;
    };
    for (const comp of onBoard) {
      if (comp.id === 'hc595') continue;
      const strips = comp.pins.map((p) => stripOf(onBoardPinHoles[comp.id][p.id]));
      expect(new Set(strips).size, `${comp.id} pins share a 5-hole strip`).toBe(comp.pins.length);
    }
  });

  it('keeps on-board parts at least 4 px apart pin-to-pin (empty separator columns)', () => {
    const MIN_PIN_GAP = 4;
    for (let i = 0; i < onBoard.length; i += 1) {
      for (let j = i + 1; j < onBoard.length; j += 1) {
        const a = onBoard[i];
        const b = onBoard[j];
        let min = Infinity;
        for (const pa of a.pins) {
          for (const pb of b.pins) {
            min = Math.min(min, Math.hypot(pa.x - pb.x, pa.y - pb.y));
          }
        }
        expect(min, `${a.id} vs ${b.id}`).toBeGreaterThanOrEqual(MIN_PIN_GAP);
      }
    }
  });

  it('lands every breadboard rail endpoint on a rail of the correct polarity', () => {
    const plusIds = /VCC|PWR_5V|JUMPER_PLUS|HC_MR/;
    const minusIds = /GND|JUMPER_GND|HC_OE/;
    for (const c of connections) {
      for (const end of [c.from, c.to]) {
        if (end.component !== 'breadboard') continue;
        const hole = breadboardHoleById[end.pin];
        expect(hole, `${c.id} ${end.pin}`).toBeTruthy();
        expect(hole!.zone.startsWith('rail-'), `${c.id} ${end.pin} not a rail hole`).toBe(true);
        if (plusIds.test(c.id)) {
          expect(RAIL_PLUS_ROWS.includes(hole!.row as (typeof RAIL_PLUS_ROWS)[number]), `${c.id} on + rail`).toBe(true);
        } else if (minusIds.test(c.id)) {
          expect(RAIL_MINUS_ROWS.includes(hole!.row as (typeof RAIL_MINUS_ROWS)[number]), `${c.id} on - rail`).toBe(true);
        }
      }
    }
  });
});

describe('breadboard physical connectivity', () => {
  /** Hole id for an endpoint that sits on the board; null for external parts. */
  const pinHoleOf = (component: string, pin: string): string | null => {
    if (component === 'breadboard') return pin;
    if (component === 'hc595') return hc595PinHoles[pin] ?? null;
    if (ON_BOARD_COMPONENTS.includes(component)) return onBoardPinHoles[component]?.[pin] ?? null;
    return null; // arduino / matrix / lcd / mic are external
  };

  it('each rail row is one continuous 50-hole bus (no mid-rail break, no bridge jumper needed)', () => {
    for (const [row, info] of Object.entries(breadboardModel.summary.railRows)) {
      expect(info.segments, `rail ${row} segments`).toHaveLength(1);
      expect(info.count, `rail ${row} holes`).toBe(50);
    }
  });

  it('one plug per hole: rail endpoints of all connections are unique', () => {
    const seen = new Map<string, string>();
    for (const c of connections) {
      for (const end of [c.from, c.to]) {
        if (end.component !== 'breadboard') continue;
        expect(seen.has(end.pin), `${c.id} reuses rail hole ${end.pin} already used by ${seen.get(end.pin)}`).toBe(false);
        seen.set(end.pin, c.id);
      }
    }
  });

  it('one plug per hole: on-board pins (hc595 included) never share a hole', () => {
    const seen = new Map<string, string>();
    const all: Record<string, Record<string, string>> = { hc595: hc595PinHoles, ...onBoardPinHoles };
    for (const [comp, holes] of Object.entries(all)) {
      for (const [pin, hole] of Object.entries(holes)) {
        expect(seen.has(hole), `${comp}.${pin} reuses hole ${hole} already used by ${seen.get(hole)}`).toBe(false);
        seen.set(hole, `${comp}.${pin}`);
      }
    }
  });

  it('wires between two board holes stay in one 5-hole strip, one rail column, or one rail polarity', () => {
    for (const c of connections) {
      const hf = pinHoleOf(c.from.component, c.from.pin);
      const ht = pinHoleOf(c.to.component, c.to.pin);
      if (!hf || !ht) continue; // at least one end is external (arduino/matrix/lcd/mic)
      const a = breadboardHoleById[hf];
      const b = breadboardHoleById[ht];
      expect(a, `${c.id} hole ${hf}`).toBeTruthy();
      expect(b, `${c.id} hole ${ht}`).toBeTruthy();
      const aRail = a!.zone.startsWith('rail-');
      const bRail = b!.zone.startsWith('rail-');
      if (!aRail && !bRail) {
        // one 5-hole strip = same column within the same zone (a..e or f..j half)
        expect(`${a!.zone}:${a!.column}`, `${c.id}: main holes ${hf} and ${ht} must share one 5-hole strip`).toBe(`${b!.zone}:${b!.column}`);
      } else if (aRail !== bRail) {
        expect(a!.column, `${c.id}: main hole ${hf} and rail hole ${ht} must be the same column`).toBe(b!.column);
      } else {
        const aPlus = (RAIL_PLUS_ROWS as readonly string[]).includes(a!.row);
        const bPlus = (RAIL_PLUS_ROWS as readonly string[]).includes(b!.row);
        expect(aPlus, `${c.id}: rail holes ${hf} and ${ht} must have the same polarity`).toBe(bPlus);
      }
    }
  });

  it('DHT11 pins stand in one straight line with 1-column pitch', () => {
    const holes = Object.values(onBoardPinHoles.dht).map((id) => breadboardHoleById[id]);
    const rows = new Set(holes.map((h) => h.row));
    expect(rows.size, 'all DHT11 pins in one row').toBe(1);
    const cols = holes.map((h) => h.column).sort((x, y) => x - y);
    expect(cols[1] - cols[0]).toBe(1);
    expect(cols[2] - cols[1]).toBe(1);
  });
});

describe('parallel matrix wire lanes', () => {
  const matrixRoutes = wireRoutes.filter(
    (route) => route.bundle === 'matrix-row' || route.bundle === 'matrix-col',
  );

  it('has one routed wire per matrix row and column', () => {
    expect(matrixRoutes).toHaveLength(16);
    expect(matrixRoutes.filter((r) => r.bundle === 'matrix-row')).toHaveLength(8);
    expect(matrixRoutes.filter((r) => r.bundle === 'matrix-col')).toHaveLength(8);
  });

  it('spaces the dedicated channels at least 6 px apart', () => {
    for (const bundle of ['matrix-row', 'matrix-col'] as const) {
      const lanes = matrixRoutes
        .filter((route) => route.bundle === bundle)
        .map((route) => route.lane!)
        .sort((a, b) => a - b);
      expect(new Set(lanes).size).toBe(8);
      for (let i = 1; i < lanes.length; i += 1) {
        expect(lanes[i] - lanes[i - 1], `${bundle} lane ${i}`).toBeGreaterThanOrEqual(
          WIRE_LANE_SPACING,
        );
      }
    }
  });

  it('routes every HC595→M1 column wire through its own 1 kOhm cell in r1k_pool', () => {
    for (let i = 0; i < 8; i += 1) {
      const id = `HC_Q${i}_C${i + 1}`;
      const route = wireRoutes.find((r) => r.connectionId === id);
      expect(route, id).toBeTruthy();
      const leadL = pinCoordOf('r1k_pool', `R${i + 1}L`);
      const leadR = pinCoordOf('r1k_pool', `R${i + 1}R`);
      const at = (p: { x: number; y: number }) =>
        route!.points.findIndex(
          (q) => Math.abs(q.x - p.x) < 1e-9 && Math.abs(q.y - p.y) < 1e-9,
        );
      const idxL = at(leadL);
      const idxR = at(leadR);
      expect(idxL, `${id} must enter R${i + 1}L`).toBeGreaterThanOrEqual(0);
      expect(idxR, `${id} must leave via R${i + 1}R`).toBeGreaterThan(idxL);
    }
  });

  it('never draws two matrix wires on top of the same segment', () => {
    const seen = new Map<string, string>();
    for (const route of matrixRoutes) {
      for (let i = 1; i < route.points.length; i += 1) {
        const a = route.points[i - 1];
        const b = route.points[i];
        const axisAligned =
          Math.abs(a.x - b.x) < 1e-9 || Math.abs(a.y - b.y) < 1e-9;
        expect(axisAligned, `${route.connectionId} segment ${i}`).toBe(true);
        const key =
          Math.abs(a.x - b.x) < 1e-9
            ? `V:${a.x.toFixed(3)}:${Math.min(a.y, b.y).toFixed(3)}:${Math.max(a.y, b.y).toFixed(3)}`
            : `H:${a.y.toFixed(3)}:${Math.min(a.x, b.x).toFixed(3)}:${Math.max(a.x, b.x).toFixed(3)}`;
        const owner = seen.get(key);
        expect(owner, `${route.connectionId} duplicates ${owner} (${key})`).toBeUndefined();
        seen.set(key, route.connectionId);
      }
    }
  });
});
