# Arduino Pet — A Small Electronic Pet

A local build guide website for a device based on the Arduino UNO R3.

The site has four tabs:

- **Schematic & Build** — interactive SVG schematic (wheel/button zoom, pan, `-fit-`, "Dots" debug layer with real breadboard holes) and a 9-step assembly panel: selecting a step highlights its components and wires on the schematic. Parallel wire bundles (8 matrix rows and 8 columns) are routed on separate tracks; hovering/clicking a connection in the step list or a wire on the schematic highlights exactly one wire (halo, endpoint pins, route label) and dims the rest. Checkboxes in the connection list, "Check step" / "Uncheck step" buttons and the overall "Built: X / 48" progress save assembly progress to `localStorage`.
- **BOM & Power** — safety warning, component list (BOM from `docs/BOM.md`), interactive 5 V power budget across 4 scenarios (`idle` / `normal` / `row8` / `matrix64`), automatic matrix driver audit (`auditMatrixDriver`), interactive 1588BS pinout tester (clickable 8×8 matrix, physical pins 1..16, 3 result scenarios) and I2C backpack soldering memo for LCD1602A.
- **Firmware** — view of `firmware/ArduinoPet/ArduinoPet.ino` with line numbers, pin table, "Copy code" button and an embedded USB Web Serial terminal for working with a live Arduino UNO (connect at 9600 baud, quick command buttons CALM/SHY/CHEERFUL/GRUMPY/Mute/Diagnostics, monospace output console).
- **Simulator** — virtual device: 8×8 matrix (`FACE_*` frames parsed straight from the `.ino`), 16×2 LCD with the same lines as the firmware, light/microphone/tilt/DHT11 control, character/Mute/diagnostics commands and a mini Serial Monitor log. Buzzer melodies are played via Web Audio API (lazy init on click). The tab contains a "Pet Simulator" | "Face Editor 8×8" switch: clickable 8×8 grid, loading ready-made faces from the firmware, real-time safe current control (LED counter per row `n / 6`, limit `MATRIX_FACE_MAX_LEDS = 28`), C++ face code generator and "Try on pet" button.

## Run the site

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
npm run preview
```

## Tests and checks

```bash
npm run test    # 6 test files, 165 tests (model + UI tests src/App.test.tsx on jsdom);
                # the Map.groupBy polyfill for Vitest 5 on Node 20 is connected in src/test-global-setup.ts
npm run lint    # oxlint
npm run build   # tsc -b + vite build
```

## GitHub Pages deployment

1. Create the `arduino-pet` repository on GitHub and link it as `origin`.
2. Enable Pages: **Settings → Pages → Source: GitHub Actions**.
3. The workflow `.github/workflows/deploy.yml` builds and deploys the site on every `push` to the `main` branch.
4. The site will be available at `https://<username>.github.io/arduino-pet/`.

Local build:

```bash
npm run build
npm run preview
```

## Fritzing contact geometry

Contact coordinates are extracted from local `.fzp` and SVG files:

```bash
npm run extract:geometry
```

- `src/data/connector-geometry.json` — component contacts; for 74HC595 the `terminal` (electrical point) is used, not the pin outline.
- `src/data/breadboard-geometry.json` — all breadboard holes, built directly from `#sockets > g` groups and circles from `breadboard.svg`.

The "Dots" button on the schematic shows real hole centers, row and column labels, the central gap, power rails, 16 pins of 74HC595 and green rings of pin-to-hole matches.

### Row driver: direct GPIO control

- Eight anode rows are connected directly to Arduino pins: D2–D7, A2, A3 (`MATRIX_ROW_PINS`). The SN74HC138N decoder and BC327 transistors have been removed from the schematic.
- Columns C1–C8 go from Q0–Q7 outputs of SN74HC595N through 1 kΩ resistors.
- Firmware keeps no more than 6 LEDs per row in each slot, so the peak row pin current is ≈ 18.7 mA — below the recommended 20 mA for ATmega328P.
- Safe `refreshMatrix` sequence: turn off current row (`LOW`) → select next row → send data to HC595 → turn on new row (`HIGH`).
- `auditMatrixDriver` checks 8 unique row pins, direct routing to anodes R1–R8, absence of obsolete parts, 1 kΩ column resistors and 220 Ω resistor in series with the buzzer.

### Breadboard: measured model

- SVG: `public/fritzing/breadboard.svg`, viewBox `0 0 468.238 151.2`.
- In SVG and FZP there are actually **830** sockets: 630 in the main field (10 rows A–J × 63 columns) and 200 in power rails (4 rows × 50).
- Pitch: 7.2 local units on both axes (Illustrator rounding to 0.001).
- Central gap: between rows E and F, 21.6 = 3 × 7.2 local units.
- Rails: W/X top, Y/Z bottom; each consists of two independent sections of 25 sockets.
- Rail polarity is not encoded in SVG, so +/− is not assigned automatically.
- The standard 830-point board (63 × 10 + 4 × 50) in the Fritzing repository is represented by a separate file `breadboard2.svg` (830 sockets). It has a vertically mirrored row orientation (A at bottom, J at top) and rail orientation (W/X bottom, Y/Z top), so direct replacement of the current `breadboard.svg` without rebinding 74HC595N and tests is not allowed. Physical binding of components is not performed until correspondence with the real board is confirmed.
- 74HC595N is inserted across the gap: pin 1 — F4, pin 8 — F11, pin 9 — E11, pin 16 — E4. All 16 pins are checked by tests with a tolerance of 0.02 world units.

## Firmware

Sketch: `firmware/ArduinoPet/ArduinoPet.ino`

The matrix row driver is based on direct GPIO control:

- `ROW_PINS[8] = { 2, 3, 4, 5, 6, 7, A2, A3 }` — anodes R1–R8, active level HIGH.
- `refreshMatrix()` performs the safe sequence:
  `digitalWrite(ROW_PINS[previousRow], LOW)` → `currentRow = (currentRow + 1) & 7` →
  `shiftOutByte(~currentFace[currentRow])` → `digitalWrite(ROW_PINS[currentRow], HIGH)`.
- In `setup()` all rows are first set to LOW, then to OUTPUT (no false turn-on).

Matrix multiplexing runs on Timer1 in CTC mode (`OCR1A = 499`, 2 ms per row, 500 slots/s, 16 ms / 62.5 Hz frame) via `ISR(TIMER1_COMPA_vect)`; therefore the matrix does not conflict with the `tone()` buzzer (Timer2). Additionally:

- DHT11 reading is protected by a 40-bit timeout; after 3 consecutive errors the sensor is considered unavailable (`hasTemp = false`);
- LCD shows DHT11 temperature and humidity (`24C 45% CALM`), quiet mode status — `[M]` in the second line;
- Face animations without `delay()`: blinking (`FACE_BLINK`, ~160 ms every 4 s), sleep frames (`FACE_SLEEP` / `FACE_SLEEP_ALT`, 1 s) and joy (`FACE_HAPPY` / `FACE_HAPPY_ALT`, 300 ms); waking up from darkness goes through `SURPRISE` and returns to `NORMAL`;
- Buzzer plays non-blocking melodies (sequencer on `millis()`), including a welcome in `setup()`;
- Character (CALM/SHY/CHEERFUL/GRUMPY) is chosen by commands '1'..'4' in Serial Monitor and saved to EEPROM (address 2 after signature 'A','P');
- 'm'/'M' — quiet Mute mode (EEPROM, address 3); 'd'/'D' — sensor diagnostics in Serial (LDR, microphone, tilt, DHT11, LCD address, character and state);
- Sound detector — by `micMax − micMin` swing over a 50 ms window;
- `SLEEP` fixed: does not overwrite active ANGRY/SCARED windows (priority ANGRY > SCARED > SLEEP > HAPPY);
- `Wire.setWireTimeout(25000, true)` — I2C protection against LCD bus hang.

Compilation (if arduino-cli is installed, without uploading to the board):

```bash
arduino-cli compile --fqbn arduino:avr:uno firmware/ArduinoPet
```

## Limitations

- **Do not power the matrix before physical measurements** (see §6 `docs/ELECTRICAL_SAFETY_AUDIT.md`): a diode test of the 1588BS pinout, Vf and row current measurement, LCD/microphone/buzzer and UNO board current measurements, and buzzer type confirmation are required.
- The schematic is **not ready for assembly**: physical assembly, powering the matrix and testing on a real device have not been performed; remaining risks — unmeasured peripheral currents and matrix parameters (see `docs/`).
- Power rail polarity is not determined from SVG: assignment of +5 V / GND remains a design decision and must be verified on the real board.
- LCD I2C address may be 0x27 or 0x3F — change it in the sketch if needed.
- The microphone module must have an analog output AOUT.
- SW-520D is considered a two-contact switch with internal pull-up.
- Buzzer is connected through a 220 Ω resistor (D11 → 220 Ω → buzzer "+" → GND); D11 current is limited to ≈ 23.9 mA even on short circuit. Buzzer type and current still need to be measured; with a magnetic buzzer — add an NPN switch.
- Row current with a fully lit row: peak **27.6 mA** (8 × 3.45 mA; up to **29.05 mA** with −5% column resistor tolerance). In standard faces the firmware lights no more than 6 LEDs per row — row pin peak **18.72 mA** (worst 19.71 mA), below the recommended 20 mA. Column resistors 1 kΩ (preferably 1% or measured). Vf 1.8 V is a typical value, not specified minimum; at Vf = 0 the 6-LED row current is limited to 33.16 mA, below the absolute maximum of 40 mA. Vf and row current still need to be measured before powering on.
