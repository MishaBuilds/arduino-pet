import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n/useI18n';
import { tFaceEditor } from '../i18n/ui';
import type { Lang } from '../i18n/ui';
import {
  type FaceMap,
  type FaceMask,
  faceToCppLiteral,
  rowLitCount,
  totalLitCount,
} from '../utils/petFaces';

const ROWS = 8;
const COLS = 8;
const MAX_LEDS_PER_ROW = 6;
const MAX_LEDS_TOTAL = 28;

interface FaceEditorProps {
  faces: FaceMap;
  onApplyToPet: (mask: FaceMask) => void;
  onBackToSimulator: () => void;
}

function cellBit(byte: number, col: number): boolean {
  return Boolean(byte & (1 << (COLS - 1 - col)));
}

export function FaceEditor({ faces, onApplyToPet, onBackToSimulator }: FaceEditorProps) {
  const { lang } = useI18n();
  const presetNames = useMemo(() => Object.keys(faces).sort(), [faces]);

  const [grid, setGrid] = useState<FaceMask>(Array(ROWS).fill(0));
  const [faceName, setFaceName] = useState('CUSTOM');
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  const rowCounts = useMemo(() => grid.map((byte) => rowLitCount(byte)), [grid]);
  const totalLit = useMemo(() => totalLitCount(grid), [grid]);
  const rowOverLimit = rowCounts.some((n) => n > MAX_LEDS_PER_ROW);
  const totalOverLimit = totalLit > MAX_LEDS_TOTAL;

  const toggleCell = useCallback((row: number, col: number) => {
    setGrid((prev) => {
      const next = [...prev];
      next[row] = next[row] ^ (1 << (COLS - 1 - col));
      return next;
    });
  }, []);

  const clearGrid = useCallback(() => setGrid(Array(ROWS).fill(0)), []);

  const invertGrid = useCallback(() => {
    setGrid((prev) => prev.map((byte) => byte ^ 0xff));
  }, []);

  const loadPreset = useCallback(
    (name: string) => {
      const mask = faces[name];
      if (mask) setGrid([...mask]);
    },
    [faces]
  );

  // An empty name would emit an invalid identifier ("FACE_[8]"): fall back to CUSTOM.
  const safeFaceName = faceName.trim() || 'CUSTOM';
  const cppCode = useMemo(
    () => `const byte FACE_${safeFaceName}[8] = { ${faceToCppLiteral(grid)} };`,
    [safeFaceName, grid]
  );

  const showCopyStatus = (ok: boolean) => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    setCopied(ok);
    setCopyError(!ok);
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      setCopyError(false);
      copyTimerRef.current = null;
    }, 2000);
  };

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    },
    []
  );

  const copyCpp = async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(cppCode);
      ok = true;
    } catch {
      // Blocked clipboard (no permission, insecure context): fall back to execCommand.
      const ta = document.createElement('textarea');
      ta.value = cppCode;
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
    showCopyStatus(ok);
  };

  const applyToPet = () => {
    onApplyToPet([...grid]);
    onBackToSimulator();
  };

  const t = (key: string, vars?: Record<string, string>): string => {
    let v = tFaceEditor(lang as Lang, key);
    if (vars) {
      for (const [k, val] of Object.entries(vars)) {
        v = v.replace(`{${k}}`, val);
      }
    }
    return v;
  };

  return (
    <section className="face-editor" aria-label={t('title')}>
      <div className="face-editor-bar">
        <button type="button" className="face-btn face-btn-back" onClick={onBackToSimulator}>
          {t('back')}
        </button>
        <span className="face-title">{t('title')}</span>
        <div className="face-status">
          {totalOverLimit ? (
            <span className="face-warn">
              {t('totalOver', { totalLit: String(totalLit), MAX_LEDS_TOTAL: String(MAX_LEDS_TOTAL) })}
            </span>
          ) : (
            <span className="face-ok">
              {t('totalOk', { totalLit: String(totalLit), MAX_LEDS_TOTAL: String(MAX_LEDS_TOTAL) })}
            </span>
          )}
        </div>
      </div>

      <div className="face-grid">
        {grid.map((byte, row) => (
          <div key={row} className="face-row">
            {Array.from({ length: COLS }, (_: unknown, col: number) => {
              const on = cellBit(byte, col);
              const rowOver = rowCounts[row] > MAX_LEDS_PER_ROW;
              return (
                <button
                  key={col}
                  type="button"
                  className={`face-cell ${on ? 'face-cell-on' : ''} ${rowOver ? 'face-cell-row-over' : ''}`}
                  onClick={() => toggleCell(row, col)}
                  aria-label={t('cellAria', { row: String(row + 1), col: String(col + 1) })}
                />
              );
            })}
          </div>
        ))}
      </div>

      <div className="face-row-counts">
        {rowCounts.map((n, row) => {
          const over = n > MAX_LEDS_PER_ROW;
          return (
            <div key={row} className={`face-row-count ${over ? 'face-row-count-over' : ''}`}>
              R{row + 1}: <span className="face-row-n">{n}</span> / {MAX_LEDS_PER_ROW}
            </div>
          );
        })}
      </div>

      <div className="face-actions">
        <button type="button" className="face-btn" onClick={clearGrid}>
          {t('clear')}
        </button>
        <button type="button" className="face-btn" onClick={invertGrid}>
          {t('invert')}
        </button>
        <div className="face-presets">
          {presetNames.map((name) => (
            <button
              key={name}
              type="button"
              className="face-btn face-btn-preset"
              onClick={() => loadPreset(name)}
            >
              {name.replace('FACE_', '')}
            </button>
          ))}
        </div>
      </div>

      <div className="face-cpp">
        <div className="face-cpp-row">
          <label>{t('faceName')}</label>
          <input
            className="face-input"
            value={faceName}
            onChange={(e) => setFaceName(e.target.value.replace(/[^A-Za-z0-9_]/g, ''))}
            placeholder="CUSTOM"
          />
          <button type="button" className="face-btn face-btn-copy" onClick={copyCpp}>
            {copied ? t('copied') : t('copyCode')}
          </button>
          {copyError && (
            <span className="face-copy-error" role="status">
              {t('copyError')}
            </span>
          )}
        </div>
        <pre className="face-cpp-code">{cppCode}</pre>
      </div>

      <div className="face-warnings">
        {rowOverLimit && (
          <div className="face-warn">
            {t('warnRow', { MAX_LEDS_PER_ROW: String(MAX_LEDS_PER_ROW) })}
          </div>
        )}
        {totalOverLimit && (
          <div className="face-warn">
            {t('warnTotal', { MAX_LEDS_TOTAL: String(MAX_LEDS_TOTAL) })}
          </div>
        )}
        {!rowOverLimit && !totalOverLimit && (
          <div className="face-ok">{t('okCurrent')}</div>
        )}
      </div>

      <button type="button" className="face-btn face-btn-apply" onClick={applyToPet}>
        {t('apply')}
      </button>
    </section>
  );
}
