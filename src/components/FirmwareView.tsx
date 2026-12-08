import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n/useI18n';
import { tFirmware } from '../i18n/ui';
import { WebSerialPanel } from './WebSerialPanel';
import firmwareSource from '../../firmware/ArduinoPet/ArduinoPet.ino?raw';
import { pinMap } from '../data/electrical';

const pinDescriptionsEN: Record<string, string> = {
  LDR: 'LDR voltage divider 5516 + 10 kΩ; analog light signal',
  MIC: 'Microphone module AOUT; 50 ms sampling window',
  MATRIX_ROWS: '8 matrix anode rows: direct control from D2–D7, A2, A3 (no decoder)',
  HC595_DATA: 'DS — shift register data (matrix columns)',
  HC595_CLOCK: 'SHCP — SN74HC595N shift clock',
  HC595_LATCH: 'STCP — SN74HC595N output latch',
  BUZZER: 'Passive buzzer via 220 Ω resistor; type and current to be confirmed by measurement',
  DHT11: 'DHT11 DATA with external 10 kΩ pull-up to 5 V',
  TILT: 'SW-520D; uses internal INPUT_PULLUP pull-up',
  LCD_SDA: 'I2C SDA (LCD1602A + I2C module)',
  LCD_SCL: 'I2C SCL (LCD1602A + I2C module)',
};

const pinDescriptionsRU: Record<string, string> = {
  LDR: 'Делитель LDR 5516 + 10 кОм; аналоговый сигнал освещённости',
  MIC: 'AOUT микрофонного модуля; окно выборки 50 мс',
  MATRIX_ROWS: '8 анодных строк матрицы: прямое управление с D2–D7, A2, A3 (без дешифратора)',
  HC595_DATA: 'DS — данные сдвигового регистра (столбцы матрицы)',
  HC595_CLOCK: 'SHCP — такт сдвига SN74HC595N',
  HC595_LATCH: 'STCP — защёлка выходов SN74HC595N',
  BUZZER: 'Пассивный зуммер через резистор 220 Ом; тип и ток подтверждать измерением',
  DHT11: 'DATA DHT11 с внешним pull-up 10 кОм к 5 В',
  TILT: 'SW-520D; используется внутренняя подтяжка INPUT_PULLUP',
  LCD_SDA: 'I2C SDA (LCD1602A + I2C-модуль)',
  LCD_SCL: 'I2C SCL (LCD1602A + I2C-модуль)',
};

export function FirmwareView() {
  const { lang } = useI18n();
  const t = (key: string, vars?: Record<string, string>) => {
    let v = tFirmware(lang, key);
    if (vars) {
      for (const [k, val] of Object.entries(vars)) {
        v = v.replace(`{${k}}`, val);
      }
    }
    return v;
  };
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const lines = useMemo(() => firmwareSource.replace(/\r\n/g, '\n').split('\n'), []);
  const pinRows = useMemo(
    () =>
      Object.entries(pinMap).map(([key, value]) => ({
        key,
        pins: Array.isArray(value) ? value.join(', ') : value,
        desc: (lang === 'en' ? pinDescriptionsEN : pinDescriptionsRU)[key] ?? '',
      })),
    [lang]
  );

  const copyCode = useCallback(async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(firmwareSource);
      ok = true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = firmwareSource;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      document.body.removeChild(ta);
    }
    // One status timer at a time: the previous one must not clear a fresh status.
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    setCopied(ok);
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, 2000);
  }, []);

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    },
    []
  );

  return (
    <div className="firmware-view">
      <h2>{t('title')}</h2>

      <div className="firmware-meta">
        <div className="card">
          <strong>{t('board')}</strong>
          Arduino UNO R3 (ATmega328P)
        </div>
        <div className="card">
          <strong>{t('fqbn')}</strong>
          <code>arduino:avr:uno</code>
        </div>
        <div className="card">
          <strong>{t('build')}</strong>
          <code>arduino-cli compile --fqbn arduino:avr:uno firmware/ArduinoPet</code>
        </div>
        <div className="card">
          <strong>{t('serialCommands')}</strong>
          <ul className="fw-commands">
            <li>{lang === 'en' ? <><code>'1'</code>..<code>'4'</code> — personality: CALM, SHY, CHEERFUL, GRUMPY; saved to EEPROM (address 2).</> : <>коды <code>'1'</code>..<code>'4'</code> — характер: CALM, SHY, CHEERFUL, GRUMPY; сохраняется в EEPROM (адрес 2).</>}</li>
            <li>{lang === 'en' ? <><code>'m'</code> / <code>'M'</code> — mute mode: silences the buzzer and saves to EEPROM (address 3).</> : <>коды <code>'m'</code> / <code>'M'</code> — тихий режим Mute: глушит зуммер и сохраняется в EEPROM (адрес 3).</>}</li>
            <li>{lang === 'en' ? <><code>'d'</code> / <code>'D'</code> — live diagnostics: LDR, microphone, tilt, DHT11, LCD address and current state.</> : <>коды <code>'d'</code> / <code>'D'</code> — живая диагностика: LDR, микрофон, наклон, DHT11, адрес LCD и текущее состояние.</>}</li>
          </ul>
        </div>
      </div>

      <h3>{t('whatItDoes')}</h3>
      <ul className="fw-features">
        <li>{lang === 'en' ? 'LCD1602A shows temperature and humidity from DHT11, status <code>[M]</code> in mute mode.' : 'LCD1602A показывает температуру и влажность с DHT11, статус <code>[M]</code> при тихом режиме.'}</li>
        <li>{lang === 'en' ? '8×8 matrix: blinking, sleep and happy frames, wake-up via surprise (SURPRISE).' : 'Матрица 8×8: моргание, кадры сна и радости, пробуждение через удивление (SURPRISE).'}</li>
        <li>{lang === 'en' ? 'Buzzer plays non-blocking short melodies; in Mute mode sound is fully off.' : 'Зуммер играет неблокирующие короткие мелодии; в режиме Mute звук полностью отключён.'}</li>
      </ul>

      <h3>{t('pins')}</h3>
      <table className="data">
        <thead>
          <tr><th>{t('signal')}</th><th>{t('pin')}</th><th>{t('purpose')}</th></tr>
        </thead>
        <tbody>
          {pinRows.map((row) => (
            <tr key={row.key}>
              <td>{row.key}</td>
              <td><code>{row.pins}</code></td>
              <td>{row.desc}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <WebSerialPanel />

      <h3>{t('sourceCode', { lines: String(lines.length) })}</h3>
      <div className="copy-row">
        <button onClick={copyCode}>{t('copyCode')}</button>
        {copied && <span className="copied">{t('copied')}</span>}
      </div>
      <pre className="code-block">
        <code>
          {lines.map((line, i) => (
            <span className="code-line" key={i}>{line}</span>
          ))}
        </code>
      </pre>
    </div>
  );
}
