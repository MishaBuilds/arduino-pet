import { useCallback, useMemo, useState } from 'react';
import { useI18n } from '../i18n/useI18n';
import { tHardware } from '../i18n/ui';
import { MATRIX_1588BS_PINOUT, type Matrix1588BsPin } from '../data/electrical';

const ROWS = 8;
const COLS = 8;

// Map logical R1..R8 / C1..C8 → physical pin numbers from MATRIX_1588BS_PINOUT.
const pinByRow = new Map<number, number>();
const pinByCol = new Map<number, number>();
for (const p of MATRIX_1588BS_PINOUT) {
  if (p.type === 'anode' && p.row != null) pinByRow.set(p.row + 1, p.physicalPin);
  if (p.type === 'cathode' && p.column != null) pinByCol.set(p.column + 1, p.physicalPin);
}

type Scenario = 'matched' | 'rotated' | 'commonCathode';

const SCENARIOS: Scenario[] = ['matched', 'rotated', 'commonCathode'];

const PRESETS = [
  { label: 'R1, C1', labelEn: 'Corner (R1, C1)', r: 1, c: 1 },
  { label: 'R8, C8', labelEn: 'Corner (R8, C8)', r: 8, c: 8 },
  { label: 'R4, C4', labelEn: 'Center (R4, C4)', r: 4, c: 4 },
];

export function HardwareCheck() {
  const { lang } = useI18n();
  const [row, setRow] = useState(1);
  const [col, setCol] = useState(1);
  const [scenario, setScenario] = useState<Scenario>('matched');

  const rowPin = pinByRow.get(row) ?? 0;
  const colPin = pinByCol.get(col) ?? 0;

  const t = useCallback((key: string) => tHardware(lang, key), [lang]);

  const result = useMemo(() => {
    const invRow = 9 - row;
    const invCol = 9 - col;
    switch (scenario) {
      case 'matched':
        return t('resultMatched')
          .replace('{row}', String(row))
          .replace('{rowPin}', String(rowPin))
          .replace('{col}', String(col))
          .replace('{colPin}', String(colPin));
      case 'rotated':
        // A 180° rotation in the plane moves the visual cell (row, col) to the
        // documented cell (invRow, invCol). On a DIP-16 the lead positions swap
        // pairwise (pin 1 ↔ 9, 2 ↔ 10, … 8 ↔ 16) but pin functions do not move,
        // so the pins to drive are the pins of the inverted row and column —
        // no pin arithmetic (17 - pin would mirror the package instead).
        return t('resultRotated')
          .replace('{rowPin}', String(pinByRow.get(invRow) ?? 0))
          .replace('{invRow}', String(invRow))
          .replace('{colPin}', String(pinByCol.get(invCol) ?? 0))
          .replace('{invCol}', String(invCol));
      case 'commonCathode':
        return t('resultCommonCathode');
    }
  }, [row, col, rowPin, colPin, scenario, t]);

  const selectCell = (r: number, c: number) => {
    setRow(r);
    setCol(c);
    setScenario('matched');
  };

  return (
    <section className="hardware-check" aria-label={t('title')}>
      <h3>{t('title')}</h3>

      <div className="hc-matrix">
        {Array.from({ length: ROWS }).map((_, r) => (
          <div key={r} className="hc-row">
            {Array.from({ length: COLS }).map((_, c) => {
              const isSel = r + 1 === row && c + 1 === col;
              return (
                <button
                  key={c}
                  type="button"
                  className={`hc-cell ${isSel ? 'hc-cell-selected' : ''}`}
                  onClick={() => selectCell(r + 1, c + 1)}
                  aria-label={t('cellAria').replace('{r}', String(r + 1)).replace('{c}', String(c + 1))}
                >
                  {isSel ? '●' : ''}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <div className="hc-presets">
        {PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            className="hc-preset"
            onClick={() => selectCell(p.r, p.c)}
          >
            {lang === 'en' ? p.labelEn : p.label}
          </button>
        ))}
      </div>

      <div className="hc-pins">
        <div className="hc-pin-group">
          <span className="hc-pin-label">{t('rowLabel').replace('{row}', String(row))}</span>
          <span className="hc-pin-number">№{rowPin}</span>
          <span className="hc-pin-route">{t('routePlus')}</span>
        </div>
        <div className="hc-pin-group">
          <span className="hc-pin-label">{t('colLabel').replace('{col}', String(col))}</span>
          <span className="hc-pin-number">№{colPin}</span>
          <span className="hc-pin-route">{t('routeMinus')}</span>
        </div>
      </div>

      <div className="hc-scenarios">
        {SCENARIOS.map((s) => (
          <button
            key={s}
            type="button"
            className={`hc-scenario ${s === scenario ? 'hc-scenario-active' : ''}`}
            onClick={() => setScenario(s)}
          >
            {t(`scenario${s.charAt(0).toUpperCase() + s.slice(1)}`)}
          </button>
        ))}
      </div>

      <div className="hc-result">{result}</div>

      <h3>{t('solderTitle')}</h3>
      <div className="hc-soldering">
        <div className="hc-solder-scheme" aria-label={lang === 'en' ? 'I2C-to-LCD1602A wiring mini-scheme' : 'Мини-схема подключения I2C к LCD1602A'}>
          <div className="hc-lcd">LCD1602A<br/><span className="hc-back">{lang === 'en' ? 'back of screen' : 'сзади экрана'}</span></div>
          <div className="hc-arrow">↓ 4 pins out (male-female) ↓</div>
          <div className="hc-i2c">I2C backpack<br/><span className="hc-back">{lang === 'en' ? 'blue contrast screw at back' : 'синий винт контрастности сзади'}</span></div>
        </div>
        <ul className="hc-solder-list">
          <li>{lang === 'en' ? 'Solder the I2C backpack to the LCD1602A pins at the back of the screen.' : 'Сзади экрана припаяйте I2C-платку к контактам LCD1602A.'}</li>
          <li>Pin 1 VSS ↔ GND, remaining pins in order on the board.</li>
          <li>{lang === 'en' ? '4 pins out for the male-female connector.' : '4 штырька наружу для разъёма папа-мама.'}</li>
          <li>{lang === 'en' ? 'Blue contrast screw at back of board.' : 'Синий винт контрастности сзади платы.'}</li>
        </ul>
      </div>
    </section>
  );
}

export { type Matrix1588BsPin };
