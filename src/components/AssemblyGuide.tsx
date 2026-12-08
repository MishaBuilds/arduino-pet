import { useEffect, useRef, useState } from 'react';
import {
  assemblySteps,
  componentById,
  connections,
  breadboardHoleById,
  nearestBreadboardHole,
  pinCoordOf,
} from '../data/electrical';
import { useI18n } from '../i18n/useI18n';
import { tAssembly } from '../i18n/ui';
import type { Lang } from '../i18n/ui';

const connById = new Map(connections.map((c) => [c.id, c]));

// Progress only counts connections that the guide actually lists.
const STEP_CONNECTION_IDS = new Set(assemblySteps.flatMap((s) => s.connectionIds));
const STORAGE_KEY = 'arduino-pet-assembly-checked-v1';

const EN_COMPONENT_NAME: Record<string, string> = {
  arduino: 'Arduino UNO R3',
  breadboard: 'Breadboard 830 points',
  hc595: 'SN74HC595N',
  matrix: 'LED matrix 8×8 1588BS',
  ldr: 'Photoresistor 5516',
  mic: 'Microphone sensor',
  tilt: 'SW-520D (tilt)',
  dht: 'DHT11',
  lcd: 'LCD1602A + I2C',
  buzzer: 'Buzzer (passive)',
  r1k_pool: '1 kΩ resistors (×8 columns)',
  r10k_ldr: '10 kΩ resistor (LDR)',
  r220_buzzer: '220 Ω resistor (buzzer)',
  r10k_dht: '10 kΩ resistor (DHT11)',
};

const componentName = (id: string, lang: Lang) => {
  if (id === 'arduino') return 'Arduino UNO R3';
  if (lang === 'en') return EN_COMPONENT_NAME[id] ?? id;
  return componentById[id]?.name ?? id;
};

// English translations of the assembly step texts (source texts in electrical.ts are Russian).
const EN_STEP_TITLE: Record<string, string> = {
  step1: 'Prepare Arduino, breadboard and power rails',
  step2: 'Arduino power to breadboard rails',
  step3: 'SN74HC595N shift register',
  step4: 'LED matrix 1588BS and 1 kΩ resistors',
  step5: 'LDR and microphone',
  step6: 'SW-520D and DHT11',
  step7: 'LCD1602A (I2C)',
  step8: 'Buzzer via 220 Ω',
  step9: 'Final check and upload',
};

const EN_STEP_EXPLANATION: Record<string, string> = {
  step1: 'Place the Arduino UNO R3 and breadboard on the work surface. Connect the breadboard power rails with jumpers: lower red (bot+, hole y5) to upper red (top+, w5) and lower blue (bot−, z5) to upper blue (top−, x5). Leave holes y3/z3 free — Arduino power wires will go there on the next step (one pin per hole). Do not connect power yet.',
  step2: 'Connect Arduino 5 V to the lower red rail (bot+, hole y3) and GND to the lower blue rail (bot−, z3). All four breadboard rails are now powered.',
  step3: 'Insert SN74HC595N across the central gap (pins in e4..e11 and f4..f11). Power with short jumpers to the rails: VCC → upper + (w4), MR → upper + (w10), OE → upper − (x7), GND → lower − (z11). Data and clock from D8/D9/D10.',
  step4: 'Insert 8 × 1 kΩ resistors vertically across the gap in columns 13..20 (top leg in row e, bottom leg in row f). Wires from Q0–Q7 go into the upper groups of these columns (a..e); wires to cathodes C1–C8 leave from the lower groups (f..j) in parallel tracks to M1. Rows R1–R8 connect directly to D2–D7, A2, A3. On the schematic M1 is shown on the right; in practice it can be plugged into the free right columns of the breadboard.',
  step5: 'Insert LDR into column 23 across the gap (legs e23/f23), 10 kΩ resistor horizontally in row h: h23/h25: upper rail + (w23) → LDR → node f23..j23 → A0 and 10 kΩ (h23) → upper rail − (x25, same column 25). Leave the microphone module next to the board: VCC → lower + (y40), GND → lower − (z41), AOUT → A1.',
  step6: 'Insert SW-520D into e27/f28: contact e27 → D13, contact f28 → lower − (z28). Insert DHT11 in a straight line in the lower half of columns 34..36 (pins f34, f35, f36): VCC (f34) → upper + (w34), DATA (f35) → D12 and via 10 kΩ pull-up (h35 — same strip f35..j35, h37 → upper + w37), GND (f36) → upper − (x36).',
  step7: 'Leave the LCD to the right of the breadboard: VCC → lower + (y45), GND → lower − (z46), SDA → A4, SCL → A5.',
  step8: 'Insert the 220 Ω resistor across the gap in column 30 (e30/f30), the buzzer in h30/e33: D11 → e30, node f30..j30 (f30→h30) → buzzer "+", buzzer "−" (e33) → upper − (x33, same column 33) with a short jumper.',
  step9: 'Check common ground and absence of short circuits, then upload ArduinoPet.ino and open Serial Monitor.',
};

const EN_STEP_CHECK: Record<string, string> = {
  step1: 'Both jumpers in place: upper and lower + and − rails are connected.',
  step2: 'Red wire — 5 V (y3), black — GND (z3).',
  step3: 'All seven register connections completed.',
  step4: '8 columns via 1 kΩ (e13..e20 → f13..f20) and 8 rows connected directly to D2–D7/A2/A3.',
  step5: 'A0 reacts to light, A1 — to sound.',
  step6: 'On tilt, D13 closes to GND; DHT11 DATA pulled up to 5 V.',
  step7: 'I2C address is usually 0x27 or 0x3F.',
  step8: '220 Ω resistor is in series with the buzzer.',
  step9: 'Pet reacts to light, sound, tilt; no I2C/DHT11 errors.',
};

const EN_STEP_WARNINGS: Record<string, string[]> = {
  step2: ['Do not confuse polarity: red rails W/Y are +5 V, blue rails X/Z are GND.'],
  step3: ['OE → GND, MR → 5 V.'],
  step4: [
    'Do not mix up anodes and cathodes: diode test is mandatory.',
    'Arduino row pins must not be shorted to each other.',
    '1 kΩ resistors are mandatory in every column circuit.',
  ],
  step8: ['Do not connect the buzzer directly to D11.'],
};

const EN_RESISTOR: Record<string, string> = {
  '1 кОм': '1 kΩ',
  '10 кОм': '10 kΩ',
  '220 Ом': '220 Ω',
};

const resistorLabelEn = (nominal: string) => EN_RESISTOR[nominal] ?? nominal;

const EN_PIN_LABEL: Record<string, string> = {
  'Нога A': 'Leg A',
  'Нога B': 'Leg B',
  'Контакт 1': 'Contact 1',
  'Контакт 2': 'Contact 2',
  ...Object.fromEntries(
    Array.from({ length: 8 }, (_, i) => [
      [`R${i + 1} верх`, `R${i + 1} top`],
      [`R${i + 1} низ`, `R${i + 1} bottom`],
    ]).flat()
  ) as Record<string, string>,
};

const EN_CONN_PURPOSE: Record<string, string> = {
  PWR_5V_RAIL: '5 V power to breadboard rail',
  PWR_GND_RAIL: 'Ground to breadboard rail',
  JUMPER_PLUS_TOP: 'Jumper: lower red rail (bot+, y5) to upper red rail (top+, w5)',
  JUMPER_GND_TOP: 'Jumper: lower blue rail (bot−, z5) to upper blue rail (top−, x5)',
  HC_DS: 'Data to shift register',
  HC_SHCP: 'Shift register clock',
  HC_STCP: 'Shift register output latch',
  HC_VCC: 'SN74HC595N power — jumper to upper + (w4)',
  HC_GND: 'SN74HC595N ground — jumper to lower − (z11)',
  HC_OE: 'Output enable (active low) — to upper − (x7)',
  HC_MR: 'Reset inactive — to upper + (w10)',
  HC_Q0_C1: 'Matrix column 1',
  HC_Q1_C2: 'Matrix column 2',
  HC_Q2_C3: 'Matrix column 3',
  HC_Q3_C4: 'Matrix column 4',
  HC_Q4_C5: 'Matrix column 5',
  HC_Q5_C6: 'Matrix column 6',
  HC_Q6_C7: 'Matrix column 7',
  HC_Q7_C8: 'Matrix column 8',
  LDR_VCC: 'Photoresistor power from upper + (w23)',
  LDR_A0: 'Light analog signal (node f23..j23 → A0)',
  LDR_R10K: 'Divider node to 10 kΩ resistor (h23)',
  LDR_GND: 'Lower divider leg to upper − (x25, same column 25)',
  MIC_VCC: 'Microphone sensor power — lower + (y40)',
  MIC_GND: 'Microphone sensor ground — lower − (z41)',
  MIC_AOUT: 'Sound analog signal',
  TILT_D13: 'Tilt signal (INPUT_PULLUP), contact e27 → D13',
  TILT_GND: 'Tilt contact ground — lower − (z28)',
  DHT_VCC: 'DHT11 power from upper + (w34)',
  DHT_GND: 'DHT11 ground — upper − (x36)',
  DHT_DATA: 'DHT11 data, contact f35 → D12',
  DHT_PULLUP: 'Pull-up 10 kΩ for DHT11 (h35 — same node as f35)',
  DHT_PULLUP_VCC: 'DHT11 pull-up power — upper + (w37)',
  LCD_VCC: 'LCD1602A power — lower + (y45)',
  LCD_GND: 'LCD1602A ground — lower − (z46)',
  LCD_SDA: 'I2C SDA',
  LCD_SCL: 'I2C SCL',
  BZ_D11_R220: 'Buzzer signal via current-limiting resistor (e30)',
  BZ_R220_PLUS: 'Second lead of 220 Ω resistor → buzzer "+" (node f30..j30, h30)',
  BZ_MINUS: 'Buzzer ground — upper − (x33)',
};

const endpointLabel = (componentId: string, pinId: string, lang: Lang) => {
  if (componentId === 'arduino') return `Arduino UNO R3 · ${pinId}`;
  const component = componentById[componentId];
  const pin = component?.pins.find((p) => p.id === pinId);
  const pinLabel = lang === 'en' ? (EN_PIN_LABEL[pin?.label ?? ''] ?? pin?.label ?? pinId) : (pin?.label ?? pinId);
  return `${componentName(componentId, lang)} · ${pinLabel}`;
};

/** External modules (LCD, microphone) expose male headers: use a male-female wire. */
const jumperType = (c: { from: { component: string }; to: { component: string } }, lang: Lang) =>
  c.from.component === 'lcd' || c.to.component === 'lcd' ||
  c.from.component === 'mic' || c.to.component === 'mic'
    ? tAssembly(lang, 'jumperMf')
    : tAssembly(lang, 'jumperMm');

/** Rail rows: red (+5 V) = X (top inner) / Z (bottom outer), blue (GND) = W / Y. */
const RAIL_LABEL: Record<Lang, Record<string, string>> = {
  en: { W: 'top −', X: 'top +', Y: 'bot −', Z: 'bot +' },
  ru: { W: 'верхн. −', X: 'верхн. +', Y: 'нижн. −', Z: 'нижн. +' },
};

/**
 * Exact breadboard hole for a connection endpoint, e.g. "[e13]" for an on-board
 * part pin or "[top +]" for a power-rail hole — so the circuit can be
 * assembled on a real board without guessing.
 */
const holeHint = (
  componentId: string,
  pinId: string,
  lang: Lang,
): string | null => {
  if (componentId === 'arduino') return null;
  if (componentId === 'breadboard') {
    const hole = breadboardHoleById[pinId];
    if (!hole) return `[${pinId}]`;
    return `[${RAIL_LABEL[lang][hole.row] ?? hole.id}]`;
  }
  const near = nearestBreadboardHole(pinCoordOf(componentId, pinId), 1.5);
  if (!near) return null;
  const rail = RAIL_LABEL[lang][near.hole.row];
  return rail ? `[${rail}]` : `[${near.hole.id.toLowerCase()}]`;
};

/** Read persisted progress; a corrupt or foreign entry is ignored, never fatal. */
function loadChecked(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed.filter((id): id is string => typeof id === 'string' && STEP_CONNECTION_IDS.has(id))
    );
  } catch {
    return new Set();
  }
}

function saveChecked(ids: Set<string>) {
  try {
    if (ids.size === 0) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify([...ids]));
  } catch {
    // Storage is a convenience; private mode or a full quota must not break the UI.
  }
}

interface AssemblyGuideProps {
  /** null = overview mode ("Вся схема"), otherwise index into assemblySteps. */
  activeStep: number | null;
  onChange: (index: number | null) => void;
  /** Hide wires and parts of steps after the active one. */
  hideFuture?: boolean;
  onToggleHideFuture?: (value: boolean) => void;
  /** Wire currently hovered or selected from the guide / schematic. */
  focusedConnectionId?: string | null;
  onHoverConnection?: (id: string | null) => void;
  onSelectConnection?: (id: string) => void;
}

export function AssemblyGuide({
  activeStep,
  onChange,
  hideFuture = false,
  onToggleHideFuture,
  focusedConnectionId = null,
  onHoverConnection,
  onSelectConnection,
}: AssemblyGuideProps) {
  const { lang } = useI18n();
  const steps = assemblySteps;
  const step = activeStep === null ? null : steps[activeStep];
  const [checkedIds, setCheckedIds] = useState<Set<string>>(loadChecked);
  // The initial state comes from storage: writing it back on mount would race
  // a newer write of the other open tab, so the first save is skipped.
  const skipFirstSave = useRef(true);

  useEffect(() => {
    if (skipFirstSave.current) {
      skipFirstSave.current = false;
      return;
    }
    saveChecked(checkedIds);
  }, [checkedIds]);

  // A second tab changed the progress: adopt its version instead of overwriting it.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== STORAGE_KEY) return;
      setCheckedIds(loadChecked());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const toggleChecked = (id: string) => {
    setCheckedIds((prev) => {
      // Merge with the actual storage, so progress checked in another tab survives.
      const next = new Set([...loadChecked(), ...prev]);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const stepDone = (ids: readonly string[]) =>
    ids.length > 0 && ids.every((id) => checkedIds.has(id));

  const toggleStep = (ids: readonly string[]) => {
    setCheckedIds((prev) => {
      // Same merge as toggleChecked: decide "all done" on the actual storage state.
      const next = new Set([...loadChecked(), ...prev]);
      const allDone = ids.length > 0 && ids.every((id) => next.has(id));
      for (const id of ids) {
        if (allDone) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  };

  const doneCount = [...STEP_CONNECTION_IDS].filter((id) => checkedIds.has(id)).length;
  const total = STEP_CONNECTION_IDS.size;
  const stepChecked = step ? step.connectionIds.filter((id) => checkedIds.has(id)).length : 0;

  const t = (key: string) => tAssembly(lang, key);

  return (
    <aside className="guide-panel">
      <div className="guide-header">
        <h2>{t('guideTitle')}</h2>
        <div className="guide-actions">
          <button
            className={activeStep === null ? 'active' : ''}
            onClick={() => onChange(null)}
          >
            {t('overview')}
          </button>
          <button onClick={() => onChange(0)}>{t('step1')}</button>
        </div>
      </div>

      <div className="guide-progress">
        <div className="guide-progress-label">
          <span>{t('builtLabel').replace('{x}', String(doneCount)).replace('{total}', String(total))}</span>
          <button
            className="guide-reset"
            onClick={() => setCheckedIds(new Set())}
            disabled={doneCount === 0}
          >
            {t('reset')}
          </button>
        </div>
        <div
          className="progress-bar"
          role="progressbar"
          aria-label={t('progressAria')}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={doneCount}
        >
          <span style={{ width: `${total > 0 ? (doneCount / total) * 100 : 0}%` }} />
        </div>
      </div>

      <div className="step-strip">
        {steps.map((s, i) => {
          const done = stepDone(s.connectionIds);
          return (
            <button
              key={s.id}
              className={[i === activeStep ? 'active' : '', done ? 'done' : '']
                .filter(Boolean)
                .join(' ')}
              title={
                done
                  ? `${lang === 'en' ? (EN_STEP_TITLE[s.id] ?? s.title) : s.title} — ${lang === 'en' ? 'step completed' : 'шаг выполнен'}`
                  : lang === 'en'
                    ? (EN_STEP_TITLE[s.id] ?? s.title)
                    : s.title
              }
              onClick={() => onChange(i)}
            >
              {i + 1}
            </button>
          );
        })}
      </div>

      {step && activeStep !== null ? (
        <section className="guide-step">
          <h3>
            {t('stepLabel').replace('{n}', String(activeStep + 1)).replace('{total}', String(steps.length))} — {lang === 'en' ? (EN_STEP_TITLE[step.id] ?? step.title) : step.title}
          </h3>
          <p>{lang === 'en' ? (EN_STEP_EXPLANATION[step.id] ?? step.explanation) : step.explanation}</p>

          <label className="hide-future">
            <input
              type="checkbox"
              checked={hideFuture}
              onChange={(event) => onToggleHideFuture?.(event.target.checked)}
            />
            {t('hideFuture')}
          </label>

          {step.warnings && step.warnings.length > 0 && (
            <div className="warnings">
              <strong>{t('important')}</strong>
              <ul>
                {step.warnings.map((w, i) => {
                  const enWarnings = EN_STEP_WARNINGS[step.id];
                  const warningText = lang === 'en' && enWarnings ? (enWarnings[i] ?? w) : w;
                  return <li key={w}>{warningText}</li>;
                })}
              </ul>
            </div>
          )}

          <h4>{t('components')}</h4>
          <ul>
            {step.components.map((id) => (
              <li key={id}>{componentName(id, lang)}</li>
            ))}
          </ul>

          <div className="conns-head">
            <h4>{t('connections')}</h4>
            <div className="conns-tools">
              <span className="step-count">
                {stepChecked} / {step.connectionIds.length}
              </span>
              <button onClick={() => toggleStep(step.connectionIds)}>
                {stepDone(step.connectionIds) ? t('uncheckStep') : t('checkStep')}
              </button>
            </div>
          </div>
          <p className="conns-hint">{t('hintFocus')}</p>
          <ol className="conns">
            {step.connectionIds.map((cid) => {
              const c = connById.get(cid);
              if (!c) return null;
              const focused = focusedConnectionId === cid;
              const checked = checkedIds.has(cid);
              return (
                <li
                  key={cid}
                  className={[
                    'conn-row',
                    focused ? 'focused' : '',
                    checked ? 'checked' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  data-connection-id={cid}
                  tabIndex={0}
                  title={`${endpointLabel(c.from.component, c.from.pin, lang)} → ${endpointLabel(c.to.component, c.to.pin, lang)}`}
                  onMouseEnter={() => onHoverConnection?.(cid)}
                  onMouseLeave={() => onHoverConnection?.(null)}
                  onFocus={() => onHoverConnection?.(cid)}
                  onBlur={() => onHoverConnection?.(null)}
                  onClick={() => onSelectConnection?.(cid)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      onSelectConnection?.(cid);
                    }
                  }}
                >
                  <input
                    type="checkbox"
                    className="conn-check"
                    checked={checked}
                    onChange={() => toggleChecked(cid)}
                    onClick={(event) => event.stopPropagation()}
                    aria-label={`${lang === 'en' ? 'Toggle:' : 'Отметить:'} ${endpointLabel(c.from.component, c.from.pin, lang)} → ${endpointLabel(c.to.component, c.to.pin, lang)}`}
                  />
                  <span className="dot" style={{ background: c.color }} />
                  <span className="conn-body">
                    <span className="conn-route">
                      <span>
                        {endpointLabel(c.from.component, c.from.pin, lang)}
                        {(() => {
                          const hint = holeHint(c.from.component, c.from.pin, lang);
                          return hint ? <span className="conn-hole">{hint}</span> : null;
                        })()}
                      </span>
                      <span className="conn-arrow"> → </span>
                      <span>
                        {endpointLabel(c.to.component, c.to.pin, lang)}
                        {(() => {
                          const hint = holeHint(c.to.component, c.to.pin, lang);
                          return hint ? <span className="conn-hole">{hint}</span> : null;
                        })()}
                      </span>
                    </span>
                    <span className="conn-purpose">
                      {lang === 'en' ? (EN_CONN_PURPOSE[c.id] ?? c.purpose) : c.purpose}
                      {c.resistor && <span className="conn-resistor">{lang === 'en' ? resistorLabelEn(c.resistor) : c.resistor}</span>}
                      <span className="conn-jumper">{jumperType(c, lang)}</span>
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>

          <div className="check">
            <strong>{t('checklist')}</strong> {lang === 'en' ? (EN_STEP_CHECK[step.id] ?? step.check) : step.check}
          </div>

          <div className="nav">
            <button disabled={activeStep === 0} onClick={() => onChange(activeStep - 1)}>
              {t('back')}
            </button>
            <button
              disabled={activeStep === steps.length - 1}
              onClick={() => onChange(activeStep + 1)}
            >
              {t('next')}
            </button>
          </div>
        </section>
      ) : (
        <section className="guide-step">
          <p>{t('overviewBody')}</p>
        </section>
      )}
    </aside>
  );
}
