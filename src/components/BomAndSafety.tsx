import { useMemo, useState } from 'react';
import { useI18n } from '../i18n/useI18n';
import { tBom } from '../i18n/ui';
import type { Lang } from '../i18n/ui';
import { HardwareCheck } from './HardwareCheck';
import {
  auditMatrixDriver,
  BUZZER_RESISTOR_LABEL,
  components,
  computePowerBudget,
  connections,
  MATRIX_1588BS_PINOUT,
  MATRIX_ROW_PINS,
  type PowerLoad,
  type PowerScenario,
} from '../data/electrical';

const scenarioDefs: { id: PowerScenario; labelKey: string; descKey: string }[] = [
  { id: 'idle', labelKey: 'scenarioIdle', descKey: 'scenarioIdleDesc' },
  { id: 'normal', labelKey: 'scenarioNormal', descKey: 'scenarioNormalDesc' },
  { id: 'row8', labelKey: 'scenarioRow8', descKey: 'scenarioRow8Desc' },
  { id: 'matrix64', labelKey: 'scenarioMatrix64', descKey: 'scenarioMatrix64Desc' },
];

const kindLabels: Record<Lang, Record<'known' | 'calculated' | 'unknown', string>> = {
  en: { known: 'datasheet', calculated: 'calculated', unknown: 'unknown' },
  ru: { known: 'datasheet', calculated: 'расчёт', unknown: 'неизвестно' },
};

function fmtMa(lang: Lang, value: number | null): string {
  const unit = lang === 'en' ? ' mA' : ' мА';
  return value === null ? '—' : `${value.toFixed(2)}${unit}`;
}

const EN_COMPONENT_NAME: Record<string, string> = {
  breadboard: 'Breadboard 830 points',
  hc595: 'SN74HC595N',
  matrix: 'LED matrix 8×8 1588BS',
  ldr: 'Photoresistor 5516',
  mic: 'Microphone sensor',
  tilt: 'SW-520D (tilt)',
  dht: 'DHT11',
  lcd: 'LCD1602A + I2C',
  buzzer: 'Buzzer (passive)',
};

const RESISTOR_LABEL: Record<string, string> = {
  '1 кОм': '1 kΩ',
  '10 кОм': '10 kΩ',
  '220 Ом': '220 Ω',
};

const resistorLabel = (nominal: string, lang: Lang) => (lang === 'en' ? (RESISTOR_LABEL[nominal] ?? nominal) : nominal);

// English labels of the power-budget rows; the data source (electrical.ts) is Russian.
const EN_POWER_LABEL: Record<string, string> = {
  arduino_uno_board: 'Arduino UNO R3 (whole board)',
  hc595_logic: 'SN74HC595N (logic, ICC)',
  dht11: 'DHT11',
  ldr_divider: 'LDR 5516 + 10 kΩ',
  tilt_pullup: 'SW-520D + internal pull-up',
  matrix_leds: 'LED matrix 1588BS (direct rows + HC595)',
  lcd_module: 'LCD1602A + I2C module (with backlight)',
  microphone_module: 'Microphone module',
  buzzer: 'Buzzer (type not confirmed)',
};

// Scenario-dependent notes differ per scenario, exactly like the Russian source.
const EN_POWER_NOTE: Record<string, string> = {
  arduino_uno_board:
    "The board's own consumption (ATmega328P, USB-UART, indicators, regulator) is not given as a single datasheet number. Measurement required.",
  hc595_logic: 'TI SCLS041J: ICC max 160 µA at 6 V. Output current is counted in the matrix row.',
  ldr_divider: 'Upper estimate in bright light: 5 V / 20 kΩ.',
  tilt_pullup: 'Closed contact with the internal 20 kΩ pull-up; open contact draws 0.',
  lcd_module: 'Backlight and I2C board current depends on the module. Measurement or module datasheet required.',
  microphone_module: 'Module model is not fixed (LM393 / MAX4466 / MAX9814 differ in current). Measurement required.',
  buzzer:
    'Buzzer type and current not confirmed. The 220 Ω resistor limits D11 current to ≈23.9 mA even on a short (below the 40 mA absolute max), but the buzzer type must still be measured.',
};

const powerNoteEn = (item: PowerLoad, scenario: PowerScenario): string => {
  if (item.id === 'dht11') {
    return scenario === 'matrix64'
      ? 'Maximum conversion current 2.5 mA (datasheet).'
      : 'Average 0.5 mA; conversion peak 2.5 mA counted in the maximum-load scenario.';
  }
  if (item.id === 'matrix_leds') {
    return scenario === 'matrix64'
      ? 'Average frame current with all 64 LEDs and −5 % column resistor tolerance. Current flows from row pins D2–D7/A2/A3 through the LEDs into the HC595 and is counted once.'
      : 'Average current per full frame; one row active per slot. Row pins and HC595 outputs carry the same current, so it is counted once.';
  }
  return EN_POWER_NOTE[item.id] ?? item.note;
};

const mainModuleIds = ['breadboard', 'hc595', 'matrix', 'lcd', 'dht', 'ldr', 'mic', 'tilt', 'buzzer'];

export function BomAndSafety() {
  const { lang } = useI18n();
  const t = (key: string) => tBom(lang, key);
  const maUnit = lang === 'en' ? ' mA' : ' мА';
  const [scenario, setScenario] = useState<PowerScenario>('normal');
  const budget = useMemo(() => computePowerBudget(scenario), [scenario]);
  const auditIssues = useMemo(() => auditMatrixDriver(connections, MATRIX_1588BS_PINOUT), []);

  const mainModules = [
    { name: 'Arduino UNO R3', qty: 1 },
    ...components
      .filter((c) => mainModuleIds.includes(c.id))
      .map((c) => ({ name: lang === 'en' ? (EN_COMPONENT_NAME[c.id] ?? c.name) : c.name, qty: 1 })),
  ];

  const col1kCount = connections.filter((c) => c.resistor === '1 кОм').length;
  const buzzer220Count = connections.filter((c) => c.resistor === BUZZER_RESISTOR_LABEL).length;
  const pull10kCount = connections.filter((c) => c.resistor === '10 кОм').length;

  const itemLabel = (i: PowerLoad) => (lang === 'en' ? (EN_POWER_LABEL[i.id] ?? i.label) : i.label);
  const itemNote = (i: PowerLoad) => (lang === 'en' ? powerNoteEn(i, scenario) : i.note);

  const unknownLabels = budget.items.filter((i) => i.kind === 'unknown').map(itemLabel);
  const activeScenario = scenarioDefs.find((s) => s.id === scenario)!;

  return (
    <div className="bom-view">
      <h2>{t('title')}</h2>

      <div className="safety-block">
        <strong>{t('safetyTitle')}</strong>
        <p>{t('safetyBody')}</p>
        <ol>
          <li>{t('safety1')}</li>
          <li>{t('safety2')}</li>
          <li>{t('safety3')}</li>
          <li>{t('safety4')}</li>
          <li>{t('safety5')}</li>
        </ol>
      </div>

      <h3>{t('modules')}</h3>
      <table className="data">
        <thead>
          <tr><th>{t('load')}</th><th>{t('qty')}</th></tr>
        </thead>
        <tbody>
          {mainModules.map((m) => (
            <tr key={m.name}><td>{m.name}</td><td>{m.qty}</td></tr>
          ))}
        </tbody>
      </table>

      <h3>{t('directRows')}</h3>
      <table className="data">
        <thead>
          <tr><th>{t('load')}</th><th>{t('qty')}</th><th>{t('note')}</th></tr>
        </thead>
        <tbody>
          <tr><td>{t('directRowsCircuit')}</td><td>{MATRIX_ROW_PINS.length}</td><td>{t('directRowsPurpose')}</td></tr>
        </tbody>
      </table>
      <p>{t('directRowsBody')}</p>

      <h3>{t('resistors')}</h3>
      <table className="data">
        <thead>
          <tr><th>{t('nominal')}</th><th>{t('qty')}</th><th>{t('note')}</th></tr>
        </thead>
        <tbody>
          <tr><td>{resistorLabel('1 кОм', lang)}</td><td>{col1kCount}</td><td>{t('resistor1kNote')}</td></tr>
          <tr><td>{resistorLabel(BUZZER_RESISTOR_LABEL, lang)}</td><td>{buzzer220Count}</td><td>{t('resistor220Note')}</td></tr>
          <tr><td>{resistorLabel('10 кОм', lang)}</td><td>{pull10kCount}</td><td>{t('resistor10kNote')}</td></tr>
        </tbody>
      </table>
      <p>{t('recCaps')}</p>

      <h3>{t('powerBudget')}</h3>
      <div className="scenario-switch">
        {scenarioDefs.map((s) => (
          <button
            key={s.id}
            className={s.id === scenario ? 'active' : ''}
            onClick={() => setScenario(s.id)}
          >
            {t(s.labelKey)}
          </button>
        ))}
      </div>
      <p>{t('scenario').replace('{label}', t(activeScenario.labelKey)).replace('{desc}', t(activeScenario.descKey))}</p>
      <table className="data">
        <thead>
          <tr><th>{t('load')}</th><th>{t('type')}</th><th>{t('current')}</th><th>{t('note')}</th></tr>
        </thead>
        <tbody>
          {budget.items.map((item) => (
            <tr key={item.id}>
              <td>{itemLabel(item)}</td>
              <td>{kindLabels[lang][item.kind]}</td>
              <td>{fmtMa(lang, item.currentMa)}</td>
              <td>{itemNote(item)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="budget-totals">
        <span>{t('known')} {budget.knownMa.toFixed(2)}{maUnit}</span>
        <span>{t('calculated')} {budget.calculatedMa.toFixed(2)}{maUnit}</span>
        <span>{t('totalLower')} {budget.totalKnownMa.toFixed(2)}{maUnit}</span>
      </div>
      <div className="unknown-note">
        {t('unknown').replace('{count}', String(budget.unknownIds.length)).replace('{labels}', unknownLabels.join('; '))}
      </div>

      <h3>{t('audit')}</h3>
      {auditIssues.length === 0 ? (
        <div className="audit-ok">
          {t('auditOk')}
        </div>
      ) : (
        <div className="audit-issues">
          <strong>{t('auditIssues')}</strong>
          <ul>
            {auditIssues.map((issue, i) => (
              <li key={`${issue.code}-${i}`}><code>{issue.code}</code> — {issue.message}</li>
            ))}
          </ul>
        </div>
      )}
      <h3>{t('hardware')}</h3>
      <HardwareCheck />
    </div>
  );
}
