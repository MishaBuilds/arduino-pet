// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from './App';
import firmwareSource from '../firmware/ArduinoPet/ArduinoPet.ino?raw';
import { assemblySteps } from './data/electrical';
import { TICK_MS } from './components/PetSimulator';
import { type SerialPort } from './components/WebSerialPanel';

// jsdom has no ResizeObserver; Schematic observes its container with it.
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('arduino-pet-lang-v1', 'ru');
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const stepStripButton = (index: number) =>
  document.querySelectorAll('.step-strip button')[index] as HTMLButtonElement;

const lcdLines = (container: HTMLElement) =>
  [...container.querySelectorAll('.lcd-line')].map((line) => line.textContent);

const openSimulator = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Симулятор' }));
};

// The simulator measures the real time between ticks, so the tests drive a
// fake performance.now in lockstep with the fake interval timers.
let simNow = 0;
const startSimClock = () => {
  simNow = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => simNow);
};
/** Advance the simulator by real ms: one tick per TICK_MS, dt == TICK_MS. */
const advanceSim = (ms: number) => {
  act(() => {
    for (let done = 0; done < ms; done += TICK_MS) {
      simNow += TICK_MS;
      vi.advanceTimersByTime(TICK_MS);
    }
  });
};
/** A single tick reporting a huge real delta (a throttled background tab). */
const advanceSimOneHugeTick = (deltaMs: number) => {
  simNow += deltaMs;
  act(() => {
    vi.advanceTimersByTime(TICK_MS);
  });
};

describe('App UI (jsdom)', () => {
  it('renders the guide tab by default: schematic svg, zoom controls, dots toggle, assembly steps', () => {
    render(<App />);
    expect(screen.getByRole('button', { name: 'Схема и сборка' })).toHaveClass('active');
    expect(document.querySelector('svg.canvas-svg')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '−' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '-fit-' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'точки' })).toBeInTheDocument();
    expect(document.querySelectorAll('.step-strip button')).toHaveLength(assemblySteps.length);
    expect(screen.getByText('Пошаговая сборка')).toBeInTheDocument();
  });

  it('navigates assembly steps and highlights active wires on the schematic', () => {
    const { container } = render(<App />);

    fireEvent.click(screen.getByRole('button', { name: 'Шаг 1' }));
    expect(screen.getByText(new RegExp(`Шаг 1 из ${assemblySteps.length}`))).toBeInTheDocument();
    expect(screen.getByText(/Проверка:/)).toBeInTheDocument();

    // Step 2 via the step strip: it carries a warnings block and 2 connections.
    fireEvent.click(stepStripButton(1));
    expect(screen.getByText(new RegExp(`Шаг 2 из ${assemblySteps.length}`))).toBeInTheDocument();
    expect(screen.getByText('Важно:')).toBeInTheDocument();
    const conns = container.querySelector('.guide-step .conns');
    expect(conns?.textContent).toContain('Питание +5 В на шину макетной платы');
    expect(conns?.textContent).toContain('Общая земля на шину макетной платы');

    // Active wires get the halo, inactive ones are dimmed, breadboard stays readable.
    expect(container.querySelectorAll('polyline[stroke="#facc15"]')).toHaveLength(2);
    expect(container.querySelectorAll('svg g[opacity="0.13"]').length).toBeGreaterThan(10);
    const breadboardImg = container.querySelector('image[href*="breadboard.svg"]');
    expect(breadboardImg?.closest('g')).toHaveAttribute('opacity', '0.92');

    fireEvent.click(screen.getByRole('button', { name: /Далее/ }));
    expect(screen.getByText(new RegExp(`Шаг 3 из ${assemblySteps.length}`))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Назад/ }));
    expect(screen.getByText(new RegExp(`Шаг 2 из ${assemblySteps.length}`))).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Вся схема' }));
    expect(screen.getByText(/обзор всей схемы/i)).toBeInTheDocument();
    expect(container.querySelectorAll('polyline[stroke="#facc15"]')).toHaveLength(0);
  });

  it('toggles the debug hole layer with the "точки" button', () => {
    const { container } = render(<App />);
    expect(container.querySelectorAll('circle[fill="#0ea5e9"]')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'точки' }));
    expect(container.querySelectorAll('circle[fill="#0ea5e9"]').length).toBeGreaterThan(600);
    expect(screen.getByRole('button', { name: 'скрыть точки' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'скрыть точки' }));
    expect(container.querySelectorAll('circle[fill="#0ea5e9"]')).toHaveLength(0);
  });

  it('BOM tab: safety block, resistor summary, driver audit, power scenarios', () => {
    const { container } = render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'BOM и питание' }));

    expect(screen.getByText(/До подачи питания на матрицу нужны измерения/)).toBeInTheDocument();

    const r10kRow = [...container.querySelectorAll('.bom-view table.data tr')]
      .find((tr) => tr.textContent?.includes('10 кОм'));
    expect(r10kRow?.textContent).toContain('2');
    expect(r10kRow?.textContent).toContain('LDR');

    const r220Row = [...container.querySelectorAll('.bom-view table.data tr')]
      .find((tr) => tr.textContent?.includes('220 Ом'));
    expect(r220Row?.textContent).toContain('1');

    expect(container.querySelector('.bom-view')?.textContent).toContain('Замечаний нет');

    // Default scenario "Норма" = 13.24 mA; switching to matrix64 = 32.21 mA.
    expect(screen.getByText(/13\.24 мА/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Матрица 64 LED' }));
    expect(screen.getByText(/32\.21 мА/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Покой' }));
    expect(screen.getByText(/1\.16 мА/)).toBeInTheDocument();
  });

  it('HardwareCheck: pinout tester shows MATRIX_1588BS_PINOUT pins and 1 кОм route', () => {
    const { container } = render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'BOM и питание' }));

    expect(screen.getByRole('heading', { name: 'Проверка железа' })).toBeInTheDocument();

    // Default R1, C1 → anode pin 9 (Row0), cathode pin 13 (Column0).
    expect(container.textContent).toContain('Вывод строки R1');
    expect(container.textContent).toContain('№9');
    expect(container.textContent).toContain('Вывод столбца C1');
    expect(container.textContent).toContain('№13');
    expect(container.textContent).toContain('+5V → 1 кОм → анод');
    expect(container.textContent).toContain('GND → катод');

    // Preset R8, C8 → anode pin 5 (Row7), cathode pin 16 (Column7).
    fireEvent.click(screen.getByRole('button', { name: 'R8, C8' }));
    expect(container.textContent).toContain('Вывод строки R8');
    expect(container.textContent).toContain('№5');
    expect(container.textContent).toContain('Вывод столбца C8');
    expect(container.textContent).toContain('№16');

    // Clicking a cell updates pins; here R1,C1 cell (top-left).
    fireEvent.click(screen.getByRole('button', { name: 'Ячейка R1, C1' }));
    expect(container.textContent).toContain('№9');
    expect(container.textContent).toContain('№13');

    // Scenarios switch the result text.
    fireEvent.click(screen.getByRole('button', { name: 'Перевёрнута на 180°' }));
    expect(container.textContent).toContain('Перевёрнута на 180°');
    // Rotated: the visual cell R1,C1 is the documented cell R8,C8, so the pins
    // to drive are the pins of row 8 (№5) and column 8 (№16).
    expect(container.textContent).toContain('вывод №5 — анод строки 8');
    expect(container.textContent).toContain('вывод №16 — катод столбца 8');

    // The opposite corner stays symmetric: R8,C8 rotated → pins of row 1 / column 1.
    // (The preset resets the scenario to "matched", so select it again.)
    fireEvent.click(screen.getByRole('button', { name: 'R8, C8' }));
    fireEvent.click(screen.getByRole('button', { name: 'Перевёрнута на 180°' }));
    expect(container.textContent).toContain('вывод №9 — анод строки 1');
    expect(container.textContent).toContain('вывод №13 — катод столбца 1');

    fireEvent.click(screen.getByRole('button', { name: '1588AS (общий катод)' }));
    expect(container.textContent).toContain('1588AS (общий катод)');
    fireEvent.click(screen.getByRole('button', { name: 'Совпало' }));
    expect(container.textContent).toContain('Совпало');
  });

  it('Firmware tab: numbered code, pin table, copy button uses the clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const { container } = render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Прошивка' }));

    const expectedLines = firmwareSource.replace(/\r\n/g, '\n').split('\n').length;
    const codeLines = container.querySelectorAll('.code-line');
    expect(codeLines).toHaveLength(expectedLines);
    expect(codeLines[0].textContent).toContain('Arduino Pet');

    expect(container.querySelectorAll('.firmware-view table.data tbody tr')).toHaveLength(11);
    expect(container.querySelector('.firmware-view')?.textContent).toContain('arduino:avr:uno');

    fireEvent.click(screen.getByRole('button', { name: 'Копировать код' }));
    expect(writeText).toHaveBeenCalledWith(firmwareSource);
    expect(await screen.findByText('Скопировано')).toBeInTheDocument();
  });

  it('guide lists numbered connections with routes and resistor chips; hover focuses exactly one wire, leave resets', () => {
    const { container } = render(<App />);

    // Step 4 = matrix columns through the 1 kOhm pool: 16 numbered rows.
    fireEvent.click(stepStripButton(3));
    const list = container.querySelector('ol.conns');
    expect(list).toBeInTheDocument();
    const rows = [...container.querySelectorAll('ol.conns li.conn-row')];
    expect(rows).toHaveLength(16);
    expect(rows[0].textContent).toContain('→');
    expect(rows[0].querySelector('.conn-resistor')?.textContent).toBe('1 кОм');

    // Step 8 = buzzer through the 220 Ohm resistor.
    fireEvent.click(stepStripButton(7));
    expect(
      [...container.querySelectorAll('ol.conns .conn-resistor')].some((c) => c.textContent === '220 Ом'),
    ).toBe(true);

    // Hovering a list row focuses exactly that wire on the schematic.
    fireEvent.click(stepStripButton(3));
    const firstRow = container.querySelector('ol.conns li.conn-row') as HTMLElement;
    const rowId = firstRow.getAttribute('data-connection-id')!;
    fireEvent.mouseOver(firstRow);

    const groups = [...container.querySelectorAll('svg g[data-connection-id]')];
    const focused = groups.filter((g) => g.getAttribute('opacity') === '1');
    expect(focused).toHaveLength(1);
    expect(focused[0].getAttribute('data-connection-id')).toBe(rowId);
    expect(groups.filter((g) => g.getAttribute('opacity') === '0.06')).toHaveLength(groups.length - 1);
    // Focused wire: amber halo, both endpoint pins, route tag.
    expect(focused[0].querySelector('polyline[stroke="#f59e0b"]')).toBeTruthy();
    expect(focused[0].querySelectorAll('circle')).toHaveLength(2);
    expect(focused[0].textContent).toContain('→');

    // Leaving the row clears the single-wire focus, back to the step highlight.
    fireEvent.mouseOut(firstRow);
    const after = [...container.querySelectorAll('svg g[data-connection-id]')];
    expect(after.filter((g) => g.getAttribute('opacity') === '0.06')).toHaveLength(0);
    expect(after.filter((g) => g.getAttribute('opacity') === '1')).toHaveLength(16);
  });

  it('clicking a wire in the svg focuses it alone and a second click clears the focus', () => {
    const { container } = render(<App />);
    fireEvent.click(stepStripButton(3)); // step 4: 16 active wires

    const target = container.querySelector('g[data-connection-id="HC_Q0_C1"]') as SVGGElement;
    const hit = target.querySelector('polyline[stroke="rgba(0,0,0,0)"]') as SVGPolylineElement;
    fireEvent.click(hit);

    let groups = [...container.querySelectorAll('svg g[data-connection-id]')];
    let focused = groups.filter((g) => g.getAttribute('opacity') === '1');
    expect(focused).toHaveLength(1);
    expect(focused[0].getAttribute('data-connection-id')).toBe('HC_Q0_C1');
    expect(groups.filter((g) => g.getAttribute('opacity') === '0.06')).toHaveLength(groups.length - 1);
    expect(focused[0].textContent).toContain('Q0');
    expect(focused[0].textContent).toContain('Col1');

    // Second click toggles the selection off: back to the step highlight.
    fireEvent.click(hit);
    groups = [...container.querySelectorAll('svg g[data-connection-id]')];
    expect(groups.filter((g) => g.getAttribute('opacity') === '0.06')).toHaveLength(0);
    expect(groups.filter((g) => g.getAttribute('opacity') === '1')).toHaveLength(16);
  });

  it('switches back from BOM/Firmware to the guide tab and restores the schematic', () => {
    const { container } = render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'BOM и питание' }));
    expect(container.querySelector('.bom-view')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Прошивка' }));
    expect(container.querySelector('.firmware-view')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Схема и сборка' }));
    expect(container.querySelector('svg.canvas-svg')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '-fit-' })).toBeInTheDocument();
    expect(document.querySelectorAll('.step-strip button')).toHaveLength(assemblySteps.length);
  });

  it('checkbox marks one connection, updates counters and survives a remount', () => {
    const { container, unmount } = render(<App />);
    fireEvent.click(stepStripButton(3)); // step 4: 16 connections

    const first = container.querySelector('ol.conns li.conn-row') as HTMLElement;
    const box = first.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);

    expect(box.checked).toBe(true);
    expect(first).toHaveClass('checked');
    expect(container.querySelector('.step-count')?.textContent).toBe('1 / 16');
    expect(screen.getByText(/Собрано: 1 \//)).toBeInTheDocument();
    expect(localStorage.getItem('arduino-pet-assembly-checked-v1')).toContain(
      first.getAttribute('data-connection-id')!,
    );

    unmount();
    const second = render(<App />);
    fireEvent.click(stepStripButton(3));
    const again = second.container.querySelector('ol.conns li.conn-row') as HTMLElement;
    expect(again.querySelector('input[type="checkbox"]')).toBeChecked();
    expect(screen.getByText(/Собрано: 1 \//)).toBeInTheDocument();
  });

  it('"Отметить шаг" checks every connection of the step and marks the step button', () => {
    const { container } = render(<App />);
    fireEvent.click(stepStripButton(1)); // step 2: 2 connections

    fireEvent.click(screen.getByRole('button', { name: 'Отметить шаг' }));

    expect(container.querySelectorAll('ol.conns input[type="checkbox"]:checked')).toHaveLength(2);
    expect(container.querySelector('.step-count')?.textContent).toBe('2 / 2');
    expect(stepStripButton(1)).toHaveClass('done');
    expect(screen.getByRole('button', { name: 'Снять шаг' })).toBeInTheDocument();
  });

  it('"Сбросить" clears progress and the stored entry', () => {
    const { container } = render(<App />);
    fireEvent.click(stepStripButton(1));
    fireEvent.click(screen.getByRole('button', { name: 'Отметить шаг' }));
    expect(localStorage.getItem('arduino-pet-assembly-checked-v1')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Сбросить' }));

    expect(container.querySelectorAll('input[type="checkbox"]:checked')).toHaveLength(0);
    expect(screen.getByText(/Собрано: 0 \//)).toBeInTheDocument();
    expect(localStorage.getItem('arduino-pet-assembly-checked-v1')).toBeNull();
    expect(stepStripButton(1)).not.toHaveClass('done');
  });

  it('ignores unknown connection ids read from storage', () => {
    localStorage.setItem('arduino-pet-assembly-checked-v1', JSON.stringify(['NOPE', 42]));
    render(<App />);
    expect(screen.getByText(/Собрано: 0 \//)).toBeInTheDocument();
  });

  it('an empty or whitespace-only stored step opens the overview, not step 1', () => {
    localStorage.setItem('arduino-pet-step-v1', '   ');
    render(<App />);
    expect(screen.getByText(/обзор всей схемы/i)).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(`Шаг 1 из ${assemblySteps.length}`))).not.toBeInTheDocument();
  });

  it('two open guide tabs keep checked ids in sync', () => {
    const stepButtonIn = (container: HTMLElement, index: number) =>
      container.querySelectorAll('.step-strip button')[index] as HTMLButtonElement;
    const rowsIn = (container: HTMLElement) =>
      [...container.querySelectorAll('ol.conns li.conn-row')] as HTMLElement[];

    const tabA = render(<App />);
    fireEvent.click(stepButtonIn(tabA.container, 1)); // step 2
    const firstId = rowsIn(tabA.container)[0].getAttribute('data-connection-id')!;
    fireEvent.click(rowsIn(tabA.container)[0].querySelector('input[type="checkbox"]')!);
    expect(localStorage.getItem('arduino-pet-assembly-checked-v1')).toContain(firstId);

    // Tab B mounts with a stale snapshot: its first render must not overwrite storage.
    const tabB = render(<App />);
    expect(localStorage.getItem('arduino-pet-assembly-checked-v1')).toContain(firstId);

    // A toggle in tab B merges tab A's progress instead of dropping it.
    fireEvent.click(stepButtonIn(tabB.container, 1));
    const secondId = rowsIn(tabB.container)[1].getAttribute('data-connection-id')!;
    fireEvent.click(rowsIn(tabB.container)[1].querySelector('input[type="checkbox"]')!);
    expect(JSON.parse(localStorage.getItem('arduino-pet-assembly-checked-v1')!)).toEqual(
      expect.arrayContaining([firstId, secondId]),
    );

    // Tab A adopts the other tab's change through the storage event.
    fireEvent(window, new StorageEvent('storage', { key: 'arduino-pet-assembly-checked-v1' }));
    expect(rowsIn(tabA.container)[1].querySelector('input[type="checkbox"]')).toBeChecked();

    // A reset in tab B propagates to tab A as well.
    fireEvent.click(tabB.container.querySelector('.guide-reset') as HTMLButtonElement);
    fireEvent(window, new StorageEvent('storage', { key: 'arduino-pet-assembly-checked-v1' }));
    expect(rowsIn(tabA.container).some((row) => row.querySelector('input')?.checked)).toBe(false);
  });

  it('Firmware tab documents the Mute and diagnostics commands', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Прошивка' }));
    const text = document.querySelector('.firmware-view')?.textContent ?? '';
    expect(text).toContain('Mute');
    expect(text).toContain('диагностика');
    expect(text).toContain("'d'");
  });

  it('simulator tab shows the 8×8 matrix, both LCD lines and the control panels', () => {
    const { container } = render(<App />);
    openSimulator();

    expect(container.querySelectorAll('.led')).toHaveLength(64);
    expect(container.querySelectorAll('.led.on')).toHaveLength(26);
    expect(lcdLines(container)).toEqual(['24C 45% CALM    ', 'Mood: NORMAL    ']);
    expect(screen.getByRole('button', { name: 'Хлопок (громкий звук)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Наклонить / Потрясти' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'GRUMPY' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Сбой DHT11/ })).toBeInTheDocument();
  });

  it('simulator: darkness sleeps the pet and light wakes it through SURPRISE', () => {
    vi.useFakeTimers();
    startSimClock();
    const { container } = render(<App />);
    openSimulator();

    fireEvent.click(screen.getByRole('button', { name: 'Темно' }));
    advanceSim(200);
    expect(lcdLines(container)[1]).toBe('Mood: SLEEP     ');

    fireEvent.click(screen.getByRole('button', { name: 'Светло' }));
    advanceSim(200);
    expect(lcdLines(container)[1]).toBe('Mood: SURPRI    ');

    advanceSim(1100);
    expect(lcdLines(container)[1]).toBe('Mood: NORMAL    ');
  });

  it('simulator: clap wins over idle but a tilt interrupts SCARED', () => {
    vi.useFakeTimers();
    startSimClock();
    const { container } = render(<App />);
    openSimulator();

    fireEvent.click(screen.getByRole('button', { name: 'Хлопок (громкий звук)' }));
    advanceSim(100);
    expect(lcdLines(container)[1]).toBe('Mood: SCARED    ');

    fireEvent.click(screen.getByRole('button', { name: 'Наклонить / Потрясти' }));
    advanceSim(100);
    expect(lcdLines(container)[1]).toBe('Mood: ANGRY     ');
  });

  it('simulator: DHT failure, Mute and diagnostics update the LCD and Serial log', () => {
    vi.useFakeTimers();
    startSimClock();
    const { container } = render(<App />);
    openSimulator();

    fireEvent.click(screen.getByRole('checkbox', { name: /Сбой DHT11/ }));
    advanceSim(100);
    expect(lcdLines(container)[0]).toBe('--C --% CALM    ');

    fireEvent.click(screen.getByRole('button', { name: 'Mute ([M])' }));
    advanceSim(100);
    expect(lcdLines(container)[1]).toBe('Mood: NORMAL[M] ');

    fireEvent.click(screen.getByRole('button', { name: 'Диагностика (d)' }));
    const log = container.querySelector('.sim-log')?.textContent ?? '';
    for (const line of ['LDR: ', 'MIC: ', 'TILT: ', 'DHT11: ', 'LCD: 0x27', 'State: ']) {
      expect(log).toContain(line);
    }
    expect(log).toContain('Mute: ON');
  });

  it('simulator: CHEERFUL keeps all 16 characters and pulses HAPPY on its timer', () => {
    vi.useFakeTimers();
    startSimClock();
    const { container } = render(<App />);
    openSimulator();

    fireEvent.click(screen.getByRole('button', { name: 'CHEERFUL' }));
    expect(lcdLines(container)[0]).toBe('24C 45% CHEERFUL');

    advanceSim(5000);
    expect(lcdLines(container)[1]).toBe('Mood: HAPPY     ');

    advanceSim(700);
    expect(lcdLines(container)[1]).toBe('Mood: NORMAL    ');
  });

  it('simulator: a long inactive tab does not fast-forward the mood (dt is clamped)', () => {
    vi.useFakeTimers();
    startSimClock();
    const { container } = render(<App />);
    openSimulator();

    fireEvent.click(screen.getByRole('button', { name: 'Хлопок (громкий звук)' }));
    advanceSim(TICK_MS);
    expect(lcdLines(container)[1]).toBe('Mood: SCARED    ');

    // Background tab: one tick reports 5 s of real time; the step is clamped,
    // so SCARED (800 ms) is still running instead of being skipped entirely.
    advanceSimOneHugeTick(5000);
    expect(lcdLines(container)[1]).toBe('Mood: SCARED    ');

    advanceSim(1000);
    expect(lcdLines(container)[1]).toBe('Mood: NORMAL    ');
  });

  it('simulator: micSpan is reported for one tick and cleared on the next', () => {
    vi.useFakeTimers();
    startSimClock();
    const { container } = render(<App />);
    openSimulator();
    const log = () => container.querySelector('.sim-log')?.textContent ?? '';

    fireEvent.click(screen.getByRole('button', { name: 'Хлопок (громкий звук)' }));
    advanceSim(TICK_MS);
    fireEvent.click(screen.getByRole('button', { name: 'Диагностика (d)' }));
    expect(log()).toContain('MIC: 480');

    advanceSim(TICK_MS);
    fireEvent.click(screen.getByRole('button', { name: 'Диагностика (d)' }));
    expect(log()).toContain('MIC: 0');
  });

  it('simulator: a repeated clap replays SCARED and never overlaps the previous melody', () => {
    const events: { type: 'start' | 'stop' }[] = [];
    class FakeGain {
      gain = { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} };
      connect(target: unknown) {
        return target;
      }
    }
    class FakeOscillator {
      type = '';
      frequency = { value: 0 };
      onended: (() => void) | null = null;
      connect(target: unknown) {
        return target;
      }
      start() {
        events.push({ type: 'start' });
      }
      stop() {
        events.push({ type: 'stop' });
      }
    }
    class FakeAudioContext {
      currentTime = 0;
      destination = {};
      createOscillator() {
        return new FakeOscillator();
      }
      createGain() {
        return new FakeGain();
      }
      resume() {
        return Promise.resolve();
      }
      close() {
        return Promise.resolve();
      }
    }
    vi.stubGlobal('AudioContext', FakeAudioContext);

    vi.useFakeTimers();
    startSimClock();
    const { container } = render(<App />);
    openSimulator();
    const clapButton = screen.getByRole('button', { name: 'Хлопок (громкий звук)' });

    fireEvent.click(clapButton); // first SCARED
    advanceSim(TICK_MS); // the tick that consumes the clap plays the melody
    expect(events.filter((e) => e.type === 'start')).toHaveLength(2);

    advanceSim(900); // SCARED (CALM: 800 ms) is over
    fireEvent.click(clapButton); // second SCARED, same mood, new reaction
    advanceSim(TICK_MS);

    const starts = events.map((e, i) => (e.type === 'start' ? i : -1)).filter((i) => i >= 0);
    expect(starts).toHaveLength(4);
    // stopAudio() ran before the second melody: both old oscillators are stopped.
    const stopsBeforeSecondMelody = events
      .slice(0, starts[2])
      .filter((e) => e.type === 'stop').length;
    expect(stopsBeforeSecondMelody).toBeGreaterThanOrEqual(2);

    // Mute stops the running melody and silences the next reaction.
    fireEvent.click(screen.getByRole('button', { name: 'Mute ([M])' }));
    fireEvent.click(clapButton);
    advanceSim(TICK_MS);
    expect(events.filter((e) => e.type === 'start')).toHaveLength(4);
    expect(lcdLines(container)[1]).toBe('Mood: SCARED[M] ');
  });

  it('simulator: keeps personality and mute across tab switches', () => {
    const { container } = render(<App />);
    openSimulator();

    fireEvent.click(screen.getByRole('button', { name: 'CHEERFUL' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mute ([M])' }));
    expect(localStorage.getItem('arduino-pet-sim-personality-v1')).toBe('CHEERFUL');
    expect(localStorage.getItem('arduino-pet-sim-muted-v1')).toBe('1');

    fireEvent.click(screen.getByRole('button', { name: 'BOM и питание' }));
    expect(screen.queryByRole('button', { name: 'Mute ([M])' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Симулятор' }));
    expect(screen.getByRole('button', { name: 'CHEERFUL' })).toHaveClass('active');
    expect(screen.getByRole('button', { name: 'Mute ([M])' })).toHaveClass('active');
    expect(lcdLines(container)[1]).toBe('Mood: NORMAL[M] ');
  });

  it('simulator: invalid stored personality or mute falls back to the defaults', () => {
    localStorage.setItem('arduino-pet-sim-personality-v1', 'BOGUS');
    localStorage.setItem('arduino-pet-sim-muted-v1', 'yes');
    render(<App />);
    openSimulator();

    expect(screen.getByRole('button', { name: 'CALM' })).toHaveClass('active');
    expect(screen.getByRole('button', { name: 'Mute ([M])' })).not.toHaveClass('active');
  });

  it('"Скрыть будущие шаги" hides wires of later steps on an early step', () => {
    const { container } = render(<App />);
    fireEvent.click(stepStripButton(0)); // step 1

    const allWires = container.querySelectorAll('svg g[data-connection-id]').length;
    const toggle = screen.getByRole('checkbox', { name: /Скрыть будущие шаги/ });
    expect(toggle).not.toBeChecked();

    fireEvent.click(toggle);

    const remaining = container.querySelectorAll('svg g[data-connection-id]');
    expect(toggle).toBeChecked();
    expect(remaining.length).toBe(assemblySteps[0].connectionIds.length);
    expect(remaining.length).toBeLessThan(allWires);
    // Future on-board parts (LCD, matrix, HC595...) are gone as well.
    expect(container.querySelector('g[data-component-id="lcd"]')).toBeNull();
    expect(container.querySelector('g[data-component-id="hc595"]')).toBeNull();
    expect(container.querySelector('image[href*="breadboard.svg"]')).not.toBeNull();

    fireEvent.click(toggle);
    expect(container.querySelectorAll('svg g[data-connection-id]').length).toBe(allWires);
  });

  it('"Приблизить шаг" zooms the scene to the step and "-fit-" restores the overview', () => {
    const { container } = render(<App />);
    fireEvent.click(stepStripButton(3)); // step 4

    const scene = () => container.querySelector('svg.canvas-svg > g')!.getAttribute('transform');
    // jsdom has no layout, so give the canvas a usable viewport.
    const canvas = container.querySelector('.canvas') as HTMLElement;
    Object.defineProperty(canvas, 'clientWidth', { value: 800, configurable: true });
    Object.defineProperty(canvas, 'clientHeight', { value: 600, configurable: true });

    const before = scene();
    fireEvent.click(screen.getByRole('button', { name: 'Приблизить шаг' }));
    const zoomed = scene();
    expect(zoomed).not.toBe(before);

    fireEvent.click(screen.getByRole('button', { name: '-fit-' }));
    expect(scene()).not.toBe(zoomed);
  });

  it('labels jumper types: male-male between boards, male-female for LCD and microphone', () => {
    const { container } = render(<App />);

    fireEvent.click(stepStripButton(3)); // step 4: matrix rows and 1 kOhm columns
    const step4 = [...container.querySelectorAll('ol.conns li.conn-row')];
    expect(step4.length).toBeGreaterThan(0);
    expect(step4.every((row) => row.querySelector('.conn-jumper')?.textContent === 'папа-папа')).toBe(true);

    fireEvent.click(stepStripButton(4)); // step 5: LDR + microphone module
    const step5 = [...container.querySelectorAll('ol.conns .conn-jumper')];
    expect(step5.filter((badge) => badge.textContent === 'папа-мама')).toHaveLength(3);

    fireEvent.click(stepStripButton(6)); // step 7: LCD module, all four wires
    const step7 = [...container.querySelectorAll('ol.conns .conn-jumper')];
    expect(step7).toHaveLength(4);
    expect(step7.every((badge) => badge.textContent === 'папа-мама')).toBe(true);
  });

  it('remembers the active tab and step after a remount', () => {
    render(<App />);
    fireEvent.click(stepStripButton(2)); // step 3
    fireEvent.click(screen.getByRole('button', { name: 'BOM и питание' }));

    cleanup();
    render(<App />);
    expect(screen.getByRole('button', { name: 'BOM и питание' })).toHaveClass('active');

    fireEvent.click(screen.getByRole('button', { name: 'Схема и сборка' }));
    expect(screen.getByText(new RegExp(`Шаг 3 из ${assemblySteps.length}`))).toBeInTheDocument();
  });

  it('Firmware tab: Web Serial panel degrades gracefully without navigator.serial', () => {
    const { container } = render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Прошивка' }));

    expect(container.querySelector('.webserial-panel')).toBeInTheDocument();
    expect(container.textContent).toContain('Chrome, Edge и Opera');
    expect(screen.queryByRole('button', { name: 'Подключить Arduino (9600)' })).not.toBeInTheDocument();
  });

  it('Firmware tab: Web Serial connect, incoming line, send command (d), disconnect', async () => {
    const encoder = new TextEncoder();
    let finishRead: (() => void) | undefined;
    const reader = {
      read: vi.fn()
        .mockResolvedValueOnce({ value: encoder.encode('Mood: CALM\n'), done: false })
        .mockImplementationOnce(() => new Promise<{ value: null; done: true }>((resolve) => {
          finishRead = () => resolve({ value: null, done: true });
        })),
      cancel: vi.fn().mockImplementation(async () => finishRead?.()),
      releaseLock: vi.fn(),
    } as unknown as ReadableStreamDefaultReader<Uint8Array>;

    let captured: Uint8Array[] = [];
    const writer = {
      write: vi.fn().mockImplementation((chunk: Uint8Array) => {
        captured.push(chunk);
        return Promise.resolve();
      }),
      releaseLock: vi.fn(),
    } as unknown as WritableStreamDefaultWriter<Uint8Array>;

    const port = {
      readable: { getReader: vi.fn().mockReturnValue(reader) },
      writable: { getWriter: vi.fn().mockReturnValue(writer) },
      open: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    } as unknown as SerialPort;

    const serial = { requestPort: vi.fn().mockResolvedValue(port) };
    Object.defineProperty(navigator, 'serial', { value: serial, configurable: true });

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Прошивка' }));

    fireEvent.click(screen.getByRole('button', { name: 'Подключить Arduino (9600)' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Отключить' })).toBeInTheDocument());
    expect(port.open).toHaveBeenCalledWith({ baudRate: 9600 });

    await waitFor(() => expect(screen.getByText('Mood: CALM')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'd: Диагностика' }));
    await waitFor(() => expect(writer.write).toHaveBeenCalledWith(encoder.encode('d\n')));

    fireEvent.click(screen.getByRole('button', { name: 'Отключить' }));
    await waitFor(() => expect(port.close).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Подключить Arduino (9600)' })).toBeInTheDocument();

    Object.defineProperty(navigator, 'serial', { value: undefined, configurable: true });
  });

  it('FaceEditor: open editor, click cells and presets light up the 8×8 grid', () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Симулятор' }));
    fireEvent.click(screen.getByRole('button', { name: 'Редактор лиц 8×8' }));

    expect(screen.getByText('Редактор лиц 8×8')).toBeInTheDocument();

    // Клик по ячейке R1,C1 зажигает её.
    const firstCell = document.querySelector('.face-grid .face-cell');
    expect(firstCell).not.toHaveClass('face-cell-on');
    fireEvent.click(firstCell!);
    expect(firstCell).toHaveClass('face-cell-on');

    // Пресет HAPPY загружает маску.
    fireEvent.click(screen.getByRole('button', { name: 'HAPPY' }));
    const lit = document.querySelectorAll('.face-cell-on');
    expect(lit.length).toBeGreaterThan(0);
  });

  it('FaceEditor: row > 6 LEDs and total > 28 show warnings', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Симулятор' }));
    fireEvent.click(screen.getByRole('button', { name: 'Редактор лиц 8×8' }));

    // Зажигаем 7 диодов в первой строке (клетки R1 C1..C7).
    const row1Cells = document.querySelectorAll('.face-grid .face-row:first-child .face-cell');
    for (let i = 0; i < 7; i++) fireEvent.click(row1Cells[i]!);

    expect(screen.getByText(/В строке более 6 диодов/)).toBeInTheDocument();

    // Очищаем и зажигаем более 28 диодов всего (все 64).
    fireEvent.click(screen.getByRole('button', { name: 'Очистить' }));
    fireEvent.click(screen.getByRole('button', { name: 'Инвертировать' }));
    expect(screen.getByText(/Всего более 28 диодов/)).toBeInTheDocument();
  });

  it('FaceEditor: copy C++ code and try on pet', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Симулятор' }));
    fireEvent.click(screen.getByRole('button', { name: 'Редактор лиц 8×8' }));

    fireEvent.click(screen.getByRole('button', { name: 'Скопировать C++ код' }));
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining('const byte FACE_CUSTOM[8]')));

    fireEvent.click(screen.getByRole('button', { name: 'Примерить на питомце' }));
    await vi.waitFor(() => expect(screen.getByText('Примерка своего лица')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Сбросить примерку' }));
    expect(screen.queryByText('Примерка своего лица')).not.toBeInTheDocument();
  });

  it('FaceEditor: an empty face name still generates valid C++ (CUSTOM fallback)', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Симулятор' }));
    fireEvent.click(screen.getByRole('button', { name: 'Редактор лиц 8×8' }));

    fireEvent.change(document.querySelector('.face-input') as HTMLInputElement, {
      target: { value: '' },
    });
    expect(document.querySelector('.face-cpp-code')?.textContent).toContain('const byte FACE_CUSTOM[8]');
  });

  it('FaceEditor: blocked clipboard shows an error, the execCommand fallback still copies', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('blocked'));
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    const execCommand = vi.fn().mockReturnValue(false);
    Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true });

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Симулятор' }));
    fireEvent.click(screen.getByRole('button', { name: 'Редактор лиц 8×8' }));
    fireEvent.click(screen.getByRole('button', { name: 'Скопировать C++ код' }));

    expect(await screen.findByText(/Не удалось скопировать/)).toBeInTheDocument();
    expect(execCommand).toHaveBeenCalledWith('copy');

    execCommand.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Скопировать C++ код' }));
    expect(await screen.findByRole('button', { name: 'Скопировано' })).toBeInTheDocument();
    expect(screen.queryByText(/Не удалось скопировать/)).not.toBeInTheDocument();
  });

  it('FaceEditor: a new copy replaces the pending status timer, unmount clears it', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const { unmount } = render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Симулятор' }));
    fireEvent.click(screen.getByRole('button', { name: 'Редактор лиц 8×8' }));

    fireEvent.click(screen.getByRole('button', { name: 'Скопировать C++ код' }));
    await act(async () => {});
    expect(screen.getByRole('button', { name: 'Скопировано' })).toBeInTheDocument();

    // Second copy inside the first window cancels the first timer...
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Скопировано' }));
    await act(async () => {});
    expect(writeText).toHaveBeenCalledTimes(2);

    // ... so the status still shows when the first timer would have fired.
    await act(async () => {
      vi.advanceTimersByTime(1500);
    });
    expect(screen.getByRole('button', { name: 'Скопировано' })).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(screen.getByRole('button', { name: 'Скопировать C++ код' })).toBeInTheDocument();

    // Unmount clears the pending timer instead of leaking it.
    fireEvent.click(screen.getByRole('button', { name: 'Скопировать C++ код' }));
    await act(async () => {});
    const clearTimeoutSpy = vi.spyOn(window, 'clearTimeout');
    unmount();
    expect(clearTimeoutSpy).toHaveBeenCalled();
    clearTimeoutSpy.mockRestore();
  });

  it('theme toggle: clicking header button switches theme and persists in localStorage', () => {
    localStorage.clear();
    localStorage.setItem('arduino-pet-lang-v1', 'ru');
    render(<App />);
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem('arduino-pet-theme-v1')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Switch to dark theme' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('arduino-pet-theme-v1')).toBe('dark');

    cleanup();
    render(<App />);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('arduino-pet-theme-v1')).toBe('dark');

    fireEvent.click(screen.getByRole('button', { name: 'Switch to light theme' }));
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem('arduino-pet-theme-v1')).toBe('light');
  });

  it('language toggle switches between Russian and English', () => {
    localStorage.clear();
    localStorage.setItem('arduino-pet-lang-v1', 'ru');
    render(<App />);
    expect(screen.getByRole('button', { name: 'Схема и сборка' })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('ru');

    fireEvent.click(screen.getByRole('button', { name: 'Switch language to English' }));
    expect(document.documentElement.lang).toBe('en');
    expect(localStorage.getItem('arduino-pet-lang-v1')).toBe('en');

    expect(screen.getByRole('button', { name: 'Schematic & Build' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'BOM & Power' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Firmware' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Simulator' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zoom step' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dots' })).toBeInTheDocument();
  });

  it('guide tab on English shows translated assembly texts', () => {
    localStorage.clear();
    localStorage.setItem('arduino-pet-lang-v1', 'ru');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Switch language to English' }));
    fireEvent.click(screen.getByRole('button', { name: 'Schematic & Build' }));
    fireEvent.click(screen.getByRole('button', { name: '1' }));

    expect(screen.getByText('Step-by-Step Assembly')).toBeInTheDocument();
    expect(screen.getByText(/Step 1 of 9/)).toBeInTheDocument();
    expect(screen.getByText(/Built: /)).toBeInTheDocument();
    expect(screen.getByText('Checklist:')).toBeInTheDocument();
    expect(screen.getAllByText('male-male').length).toBeGreaterThan(0);
  });

  it('BOM & Power tab on English shows translated texts including HardwareCheck', () => {
    localStorage.clear();
    localStorage.setItem('arduino-pet-lang-v1', 'ru');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Switch language to English' }));
    fireEvent.click(screen.getByRole('button', { name: 'BOM & Power' }));

    expect(screen.getByRole('button', { name: 'BOM & Power' })).toBeInTheDocument();
    expect(screen.getByText('Safety Requirements')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Idle' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Normal' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Matrix 64 LEDs' })).toBeInTheDocument();
    expect(screen.getByText(/All checks passed/)).toBeInTheDocument();
    expect(screen.getByText('Hardware check')).toBeInTheDocument();
    expect(screen.getByText('1588BS pinout tester')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Corner (R1, C1)' })).toBeInTheDocument();
    expect(screen.getByText('+5V → 1 kΩ → anode')).toBeInTheDocument();
  });

  it('BOM & Power tab in English translates the power-budget labels and notes', () => {
    localStorage.clear();
    localStorage.setItem('arduino-pet-lang-v1', 'ru');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Switch language to English' }));
    fireEvent.click(screen.getByRole('button', { name: 'BOM & Power' }));

    const text = document.querySelector('.bom-view')?.textContent ?? '';
    expect(text).toContain('SN74HC595N (logic, ICC)');
    expect(text).toContain('LED matrix 1588BS (direct rows + HC595)');
    expect(text).toContain('Buzzer (type not confirmed)');
    expect(text).toContain('Arduino UNO R3 (whole board)');
    // The unknown-loads note lists English labels, not the Russian data source.
    expect(text).not.toContain('Зуммер');
    expect(text).not.toContain('потребления');

    // Switching the scenario keeps the English notes (matrix64 wording).
    fireEvent.click(screen.getByRole('button', { name: 'Matrix 64 LEDs' }));
    expect(document.querySelector('.bom-view')?.textContent).toContain('all 64 LEDs');
  });

  describe('default settings (empty localStorage)', () => {
    it('opens in English with light theme and English tab names', () => {
      localStorage.clear();
      render(<App />);
      expect(document.documentElement.lang).toBe('en');
      expect(document.documentElement.dataset.theme).toBe('light');
      expect(screen.getByRole('button', { name: 'Schematic & Build' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'BOM & Power' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Firmware' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Simulator' })).toBeInTheDocument();
    });
  });
});
