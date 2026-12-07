import { useEffect, useState } from 'react';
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

const endpointLabel = (componentId: string, pinId: string, lang: Lang) => {
  if (componentId === 'arduino') return `Arduino UNO R3 · ${pinId}`;
  const component = componentById[componentId];
  const pin = component?.pins.find((p) => p.id === pinId);
  return `${componentName(componentId, lang)} · ${pin?.label ?? pinId}`;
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

  useEffect(() => {
    saveChecked(checkedIds);
  }, [checkedIds]);

  const toggleChecked = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const stepDone = (ids: readonly string[]) =>
    ids.length > 0 && ids.every((id) => checkedIds.has(id));

  const toggleStep = (ids: readonly string[]) => {
    const allDone = stepDone(ids);
    setCheckedIds((prev) => {
      const next = new Set(prev);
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
              title={done ? `${s.title} — шаг выполнен` : s.title}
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
            {t('stepLabel').replace('{n}', String(activeStep + 1)).replace('{total}', String(steps.length))} — {step.title}
          </h3>
          <p>{step.explanation}</p>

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
                {step.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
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
                      {c.purpose}
                      {c.resistor && <span className="conn-resistor">{c.resistor}</span>}
                      <span className="conn-jumper">{jumperType(c, lang)}</span>
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>

          <div className="check">
            <strong>{t('checklist')}</strong> {step.check}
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
