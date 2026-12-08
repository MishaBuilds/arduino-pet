import { useEffect, useMemo, useState } from 'react';
import { Schematic } from './components/Schematic';
import { AssemblyGuide } from './components/AssemblyGuide';
import { BomAndSafety } from './components/BomAndSafety';
import { FirmwareView } from './components/FirmwareView';
import { PetSimulator } from './components/PetSimulator';
import { assemblySteps, connections } from './data/electrical';
import { useI18n } from './i18n/useI18n';
import { t } from './i18n/ui';
import './App.css';

type Tab = 'guide' | 'bom' | 'firmware' | 'simulator';

const TABS: readonly Tab[] = ['guide', 'bom', 'firmware', 'simulator'];
const TAB_STORAGE_KEY = 'arduino-pet-tab-v1';
const STEP_STORAGE_KEY = 'arduino-pet-step-v1';

const connById = new Map(connections.map((c) => [c.id, c]));

/** Restore the last tab; a missing or foreign value falls back to the guide. */
function loadTab(): Tab {
  try {
    const raw = localStorage.getItem(TAB_STORAGE_KEY);
    if (raw && (TABS as readonly string[]).includes(raw)) return raw as Tab;
  } catch {
    // Storage is optional; private mode must not break the first render.
  }
  return 'guide';
}

/** Restore the last step; null ("Вся схема") when absent or stale. */
function loadStep(): number | null {
  try {
    const raw = localStorage.getItem(STEP_STORAGE_KEY);
    if (raw === null || raw.trim() === '') return null;
    const index = Number(raw.trim());
    if (Number.isInteger(index) && index >= 0 && index < assemblySteps.length) return index;
  } catch {
    // Same as above: storage failures degrade to the default view.
  }
  return null;
}

const TAB_KEYS: Record<Tab, string> = {
  guide: 'tabGuide',
  bom: 'tabBom',
  firmware: 'tabFirmware',
  simulator: 'tabSimulator',
};

export default function App() {
  const { lang, setLang, theme, setTheme } = useI18n();
  const [tab, setTab] = useState<Tab>(loadTab);
  const [activeStep, setActiveStep] = useState<number | null>(loadStep);
  const [hideFuture, setHideFuture] = useState(false);
  const [hoveredConnectionId, setHoveredConnectionId] = useState<string | null>(null);
  const [selectedConnectionId, setSelectedConnectionId] = useState<string | null>(null);
  useEffect(() => {
    try {
      localStorage.setItem(TAB_STORAGE_KEY, tab);
    } catch {
      // Ignore quota / private-mode failures.
    }
  }, [tab]);

  useEffect(() => {
    try {
      if (activeStep === null) localStorage.removeItem(STEP_STORAGE_KEY);
      else localStorage.setItem(STEP_STORAGE_KEY, String(activeStep));
    } catch {
      // Ignore quota / private-mode failures.
    }
  }, [activeStep]);

  // Hover wins over a click selection so the guide stays exploratory: moving
  // the pointer to another row previews that wire, leaving restores the click.
  const focusedConnectionId = hoveredConnectionId ?? selectedConnectionId;
  const toggleConnection = (id: string) => {
    setSelectedConnectionId((current) => (current === id ? null : id));
  };

  const step = activeStep === null ? null : assemblySteps[activeStep];

  const highlightedComponents = useMemo(() => {
    if (!step) return null;
    const ids = new Set<string>(step.components);
    for (const id of step.connectionIds) {
      const c = connById.get(id);
      if (c) {
        ids.add(c.from.component);
        ids.add(c.to.component);
      }
    }
    return ids;
  }, [step]);

  const highlightedConnections = useMemo(
    () => (step ? new Set(step.connectionIds) : null),
    [step]
  );

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
  }, [lang, theme]);

  return (
    <div className="app-root">
      <header className="app-header">
          <span className="brand">{t(lang, 'brand')}</span>
          <nav className="tabs">
            {TABS.map((tName) => (
              <button
                key={tName}
                className={tab === tName ? 'active' : ''}
                onClick={() => setTab(tName)}
              >
                {t(lang, TAB_KEYS[tName])}
              </button>
            ))}
          </nav>
          <div className="header-right">
            <button
              className="theme-toggle"
              onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
              aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
              title={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
            >
              {theme === 'light' ? '🌙' : '☀️'}
            </button>
            <button
              className="lang-toggle"
              onClick={() => setLang(lang === 'en' ? 'ru' : 'en')}
              aria-label={lang === 'en' ? 'Switch language to Russian' : 'Switch language to English'}
              title={lang === 'en' ? 'Switch language to Russian' : 'Switch language to English'}
            >
              {lang === 'en' ? 'EN' : 'RU'}
            </button>
          </div>
        </header>
        <div className="tab-content">
          {tab === 'guide' && (
            <div className="app-shell">
              <main className="schematic-pane">
                <Schematic
                  highlightedComponents={highlightedComponents}
                  highlightedConnections={highlightedConnections}
                  focusedConnectionId={focusedConnectionId}
                  onHoverConnection={setHoveredConnectionId}
                  onSelectConnection={toggleConnection}
                  activeStep={activeStep}
                  hideFuture={hideFuture}
                  theme={theme}
                />
              </main>
              <AssemblyGuide
                activeStep={activeStep}
                onChange={setActiveStep}
                hideFuture={hideFuture}
                onToggleHideFuture={setHideFuture}
                focusedConnectionId={focusedConnectionId}
                onHoverConnection={setHoveredConnectionId}
                onSelectConnection={toggleConnection}
              />
            </div>
          )}
          {tab === 'bom' && <BomAndSafety />}
          {tab === 'firmware' && <FirmwareView />}
          {tab === 'simulator' && <PetSimulator />}
        </div>
      </div>
  );
}
