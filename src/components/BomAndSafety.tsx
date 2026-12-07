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

  const unknownLabels = budget.items.filter((i) => i.kind === 'unknown').map((i) => i.label);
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
              <td>{item.label}</td>
              <td>{kindLabels[lang][item.kind]}</td>
              <td>{fmtMa(lang, item.currentMa)}</td>
              <td>{item.note}</td>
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
