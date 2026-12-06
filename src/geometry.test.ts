import { describe, it, expect } from 'vitest';
import geometryJson from './data/connector-geometry.json';
import {
  connections,
  wireRoutes,
  pinCoordOf,
  arduinoPins,
  arduinoPinConnectors,
  arduinoImageBox,
  imageGeometry,
  componentById,
  hc595ImageBox,
  hc595PinHoles,
} from './data/electrical';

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

const geometry = geometryJson as Record<string, ConnectorGeometryFile>;
const TOLERANCE = 1e-9;

function distance(a: { x: number; y: number }, b: { x: number; y: number }) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

describe('Fritzing connector geometry audit', () => {
  it('74HC595 has 16 logical connectors, not 32', () => {
    const connectors = geometry['74HC595_bb.svg'].connectors;
    expect(connectors).toHaveLength(16);
    expect(new Set(connectors.map((c) => c.number)).size).toBe(16);
  });

  it('74HC595 connector names are unique and resolved from FZP', () => {
    const names = geometry['74HC595_bb.svg'].connectors.map((c) => c.name).filter(Boolean);
    expect(names).toHaveLength(16);
    expect(new Set(names).size).toBe(16);
  });

  it('LED matrix has 16 logical connectors', () => {
    expect(geometry['matrix.svg'].connectors).toHaveLength(16);
  });

  it('LCD has 16 logical connectors', () => {
    expect(geometry['sparkfun-displays_lcd-16x2_breadboard.svg'].connectors).toHaveLength(16);
  });

  it('all extracted connectors have finite coordinates', () => {
    for (const file of Object.values(geometry)) {
      for (const c of file.connectors) {
        expect(Number.isFinite(c.cx)).toBe(true);
        expect(Number.isFinite(c.cy)).toBe(true);
      }
    }
  });
});

describe('Arduino UNO R3 real connector binding', () => {
  const arduinoGeometry = geometry['arduino_uno.svg'];
  const connectors = arduinoGeometry.connectors;

  it('extracts all 44 Arduino connectors with FZP names', () => {
    expect(connectors).toHaveLength(44);
    expect(connectors.filter((c) => c.name).length).toBe(44);
    expect(new Set(connectors.map((c) => c.id)).size).toBe(44);
    expect(arduinoGeometry.viewBox).toEqual({ x: 0, y: 0, w: 212.372, h: 151.2 });
  });

  it('maps every logical Arduino pin to the expected Fritzing connector and name', () => {
    for (const pin of arduinoPins) {
      const mapping = arduinoPinConnectors[pin.id];
      expect(mapping, `missing mapping for ${pin.id}`).toBeTruthy();
      const connector = connectors.find((c) => c.number === mapping.number);
      expect(connector, `connector ${mapping.number} missing for ${pin.id}`).toBeTruthy();
      expect(connector!.name).toBe(mapping.fzpName);
      expect(pin.connector).toBe(connector!.id);
    }
  });

  it('maps the physically used D2–D13, A0–A5, 5V and GND contacts', () => {
    const expected: Record<string, number> = {
      D2: 63, D3: 64, D4: 65, D5: 66, D6: 67, D7: 68,
      D8: 51, D9: 52, D10: 53, D11: 54, D12: 55, D13: 56,
      A0: 0, A1: 1, A2: 2, A3: 3, A4: 4, A5: 5,
      '5V': 87, GND: 88,
    };
    for (const [pinId, number] of Object.entries(expected)) {
      expect(arduinoPinConnectors[pinId]?.number, pinId).toBe(number);
      expect(arduinoPins.find((p) => p.id === pinId)!.connector).toBe(`connector${number}pin`);
    }
  });

  it('places every Arduino pin at the transformed SVG connector centre', () => {
    const image = imageGeometry('arduino_uno.svg', arduinoImageBox);
    for (const pin of arduinoPins) {
      const mapping = arduinoPinConnectors[pin.id];
      const connector = connectors.find((c) => c.number === mapping.number)!;
      const expected = image.toWorld(connector.cx, connector.cy);
      expect(Math.abs(pin.x - expected.x), `${pin.id} x`).toBeLessThanOrEqual(TOLERANCE);
      expect(Math.abs(pin.y - expected.y), `${pin.id} y`).toBeLessThanOrEqual(TOLERANCE);
    }
  });

  it('uses the real viewBox scale and centering, not the old approximate x=300 column', () => {
    const image = imageGeometry('arduino_uno.svg', arduinoImageBox);
    expect(image.scale).toBeCloseTo(Math.min(290 / 212.372, 210 / 151.2), 12);
    for (const pin of arduinoPins) {
      expect(pin.x).not.toBe(300);
      expect(pin.y).not.toBe(90);
      expect(pin.y).not.toBe(470);
    }
  });

  it('starts/ends every Arduino wire exactly on the bound connector', () => {
    for (const conn of connections) {
      if (conn.from.component !== 'arduino' && conn.to.component !== 'arduino') continue;
      const route = wireRoutes.find((r) => r.connectionId === conn.id)!;
      expect(route.points.length).toBeGreaterThanOrEqual(2);
      const start = pinCoordOf(conn.from.component, conn.from.pin);
      const end = pinCoordOf(conn.to.component, conn.to.pin);
      expect(distance(route.points[0], start), `${conn.id} start`).toBeLessThanOrEqual(TOLERANCE);
      expect(distance(route.points[route.points.length - 1], end), `${conn.id} end`).toBeLessThanOrEqual(TOLERANCE);
    }
  });

  it('detects a wrong connector id instead of accepting a nearby pin', () => {
    const pin = arduinoPins.find((p) => p.id === 'D2')!;
    const wrong = connectors.find((c) => c.number === 64)!; // D3, adjacent but wrong
    const image = imageGeometry('arduino_uno.svg', arduinoImageBox);
    const wrongWorld = image.toWorld(wrong.cx, wrong.cy);
    expect(wrong.name).toBe('D3 PWM');
    expect(distance(pin, wrongWorld)).toBeGreaterThan(1);
  });

  it('detects a one-unit SVG coordinate offset', () => {
    const connector = connectors.find((c) => c.number === 63)!; // D2
    const image = imageGeometry('arduino_uno.svg', arduinoImageBox);
    const exact = image.toWorld(connector.cx, connector.cy);
    const shifted = image.toWorld(connector.cx + 1, connector.cy);
    expect(Math.abs(shifted.x - exact.x)).toBeCloseTo(image.scale, 12);
    expect(Math.abs(shifted.x - exact.x)).toBeGreaterThan(TOLERANCE);
  });

  it('reports a missing contact instead of inventing a coordinate', () => {
    expect(connectors.find((c) => c.name === 'D99')).toBeUndefined();
    expect(connectors.find((c) => c.number === 999)).toBeUndefined();
  });

  it('keeps relative positions when the whole schematic is scaled and moved', () => {
    const image = imageGeometry('arduino_uno.svg', arduinoImageBox);
    const scaledBox = { x: 137, y: -42, w: arduinoImageBox.w * 2.5, h: arduinoImageBox.h * 2.5 };
    const scaledImage = imageGeometry('arduino_uno.svg', scaledBox);
    const d2 = connectors.find((c) => c.number === 63)!;
    const d3 = connectors.find((c) => c.number === 64)!;
    const before = distance(image.toWorld(d2.cx, d2.cy), image.toWorld(d3.cx, d3.cy));
    const after = distance(scaledImage.toWorld(d2.cx, d2.cy), scaledImage.toWorld(d3.cx, d3.cy));
    expect(after / before).toBeCloseTo(2.5, 12);
  });
});

describe('Wire route integrity', () => {
  it('represents every electrical connection exactly once', () => {
    expect(wireRoutes).toHaveLength(connections.length);
    expect(new Set(wireRoutes.map((r) => r.connectionId)).size).toBe(connections.length);
    for (const conn of connections) {
      expect(wireRoutes.some((r) => r.connectionId === conn.id), conn.id).toBe(true);
    }
  });

  it('starts and ends every wire exactly on its connector coordinate', () => {
    for (const conn of connections) {
      const route = wireRoutes.find((r) => r.connectionId === conn.id)!;
      const start = pinCoordOf(conn.from.component, conn.from.pin);
      const end = pinCoordOf(conn.to.component, conn.to.pin);
      expect(distance(route.points[0], start), `${conn.id} start`).toBeLessThanOrEqual(TOLERANCE);
      expect(distance(route.points[route.points.length - 1], end), `${conn.id} end`).toBeLessThanOrEqual(TOLERANCE);
    }
  });
});

describe('74HC595 binding is preserved', () => {
  it('has all 16 physical pins bound to real terminal connectors', () => {
    const hc = componentById['hc595'];
    expect(hc.pins).toHaveLength(16);
    expect(new Set(hc.pins.map((p) => p.id)).size).toBe(16);
    expect(hc.pins.some((p) => p.id === "Q7'")).toBe(true);
    for (const pin of hc.pins) {
      expect(pin.connector, pin.id).toMatch(/^connector\d+terminal$/);
      expect(Number.isFinite(pin.x)).toBe(true);
      expect(Number.isFinite(pin.y)).toBe(true);
    }
    const routes = connections.filter(
      (c) => c.from.component === 'hc595' || c.to.component === 'hc595'
    );
    for (const conn of routes) {
      const route = wireRoutes.find((r) => r.connectionId === conn.id)!;
      expect(distance(route.points[0], pinCoordOf(conn.from.component, conn.from.pin))).toBeLessThanOrEqual(TOLERANCE);
      expect(distance(route.points[route.points.length - 1], pinCoordOf(conn.to.component, conn.to.pin))).toBeLessThanOrEqual(TOLERANCE);
    }
  });

  it('binds each pin to the terminal centre, not the pin outline', () => {
    const hc = componentById['hc595'];
    const image = imageGeometry('74HC595_bb.svg', hc595ImageBox);
    const connectors = geometry['74HC595_bb.svg'].connectors;
    for (const pin of hc.pins) {
      const connector = connectors.find((c) => c.id === pin.connector)!;
      expect(connector.terminal, pin.id).toBeTruthy();
      expect(pin.connector).toBe(connector.terminal!.id);
      const terminal = image.toWorld(connector.terminal!.cx, connector.terminal!.cy);
      expect(distance(pin, terminal), pin.id).toBeLessThanOrEqual(TOLERANCE);
    }
  });

  it('maps every physical pin to a distinct breadboard hole', () => {
    const hc = componentById['hc595'];
    expect(hc.pins).toHaveLength(16);
    expect(new Set(Object.values(hc595PinHoles)).size).toBe(16);
    for (const pin of hc.pins) {
      expect(hc595PinHoles[pin.id], pin.id).toMatch(/^[A-J]\d+$/);
    }
  });
});
