import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/useI18n';
import { tSim } from '../i18n/ui';
import { FaceEditor } from './FaceEditor';
import { parseFaces, type FaceMask } from '../utils/petFaces';
import firmwareSource from '../../firmware/ArduinoPet/ArduinoPet.ino?raw';

type SimPersonality = 'CALM' | 'SHY' | 'CHEERFUL' | 'GRUMPY';
type SimMood = 'SLEEP' | 'SCARED' | 'ANGRY' | 'NORMAL' | 'HAPPY' | 'SURPRISE';

const LDR_DARK = 300;
const LDR_BRIGHT = 450;
export const TICK_MS = 50;
/**
 * Upper bound for one simulation step. A throttled background tab reports a
 * huge real delta; without the clamp the pet would skip whole moods, blinks
 * and melodies in a single tick when the tab becomes visible again.
 */
const MAX_TICK_MS = 200;

const PERSONALITY_KEY = 'arduino-pet-sim-personality-v1';
const MUTED_KEY = 'arduino-pet-sim-muted-v1';

/** Restored on every mount, so switching tabs does not lose these settings. */
function loadPersonality(): SimPersonality {
  try {
    const raw = localStorage.getItem(PERSONALITY_KEY);
    if (raw && (PERSONALITIES as readonly string[]).includes(raw)) return raw as SimPersonality;
  } catch {
    // Storage is optional; private mode must not break the first render.
  }
  return 'CALM';
}

function loadMuted(): boolean {
  try {
    return localStorage.getItem(MUTED_KEY) === '1';
  } catch {
    // Same as above: an unreadable storage means "not muted".
  }
  return false;
}

function loadInitialState(): SimState {
  return { ...INITIAL_STATE, personality: loadPersonality(), muted: loadMuted() };
}

const PERSONALITIES: SimPersonality[] = ['CALM', 'SHY', 'CHEERFUL', 'GRUMPY'];

const PERSONALITY_LABEL: Record<SimPersonality, string> = {
  CALM: 'CALM',
  SHY: 'SHY',
  CHEERFUL: 'CHEERFUL',
  GRUMPY: 'GRUMPY',
};

const FACE_OF: Record<SimMood, string> = {
  SLEEP: 'FACE_SLEEP',
  SCARED: 'FACE_SCARED',
  ANGRY: 'FACE_ANGRY',
  NORMAL: 'FACE_NORMAL',
  HAPPY: 'FACE_HAPPY',
  SURPRISE: 'FACE_SURPRISE',
};

/** LCD label exactly like the firmware helper: at most 6 characters. */
const MOOD_LABEL: Record<SimMood, string> = {
  SLEEP: 'SLEEP',
  SCARED: 'SCARED',
  ANGRY: 'ANGRY',
  NORMAL: 'NORMAL',
  HAPPY: 'HAPPY',
  SURPRISE: 'SURPRI',
};

interface SimNote {
  freq: number;
  dur: number;
}

const MELODIES: Record<string, SimNote[]> = {
  HELLO: [{ freq: 1047, dur: 80 }, { freq: 1319, dur: 80 }, { freq: 1568, dur: 120 }],
  HAPPY: [{ freq: 1047, dur: 70 }, { freq: 1319, dur: 70 }, { freq: 1568, dur: 90 }],
  SURPRISE: [{ freq: 1319, dur: 70 }, { freq: 1760, dur: 70 }],
  SCARED: [{ freq: 1200, dur: 90 }, { freq: 900, dur: 90 }],
  ANGRY: [{ freq: 400, dur: 110 }, { freq: 300, dur: 110 }],
};

/** Moods that play a melody on the buzzer in the firmware. */
const MELODY_FOR_MOOD: Partial<Record<SimMood, keyof typeof MELODIES>> = {
  HAPPY: 'HAPPY',
  SURPRISE: 'SURPRISE',
  SCARED: 'SCARED',
  ANGRY: 'ANGRY',
};

interface SimState {
  now: number;
  ldr: number;
  isDark: boolean;
  temp: number;
  hum: number;
  dhtFail: boolean;
  personality: SimPersonality;
  mood: SimMood;
  moodStart: number;
  moodDurationMs: number;
  face: string;
  blinking: boolean;
  lastBlink: number;
  lastFaceSwap: number;
  faceAlt: boolean;
  muted: boolean;
  /** Bumped on every sensor reaction (clap / tilt) that sets a mood. */
  reactionId: number;
  tiltRead: number;
  tiltUntil: number;
  micSpan: number;
  pendingLoud: number;
  pendingTilt: number;
  lastHappy: number;
  log: string[];
}

const INITIAL_STATE: SimState = {
  now: 0,
  ldr: 620,
  isDark: false,
  temp: 24,
  hum: 45,
  dhtFail: false,
  personality: 'CALM',
  mood: 'NORMAL',
  moodStart: 0,
  moodDurationMs: 0,
  face: 'FACE_NORMAL',
  blinking: false,
  lastBlink: 0,
  lastFaceSwap: 0,
  faceAlt: false,
  muted: false,
  reactionId: 0,
  tiltRead: 1,
  tiltUntil: 0,
  micSpan: 0,
  pendingLoud: 0,
  pendingTilt: 0,
  lastHappy: 0,
  log: [],
};

function moodDuration(personality: SimPersonality, mood: SimMood): number {
  if (mood === 'SURPRISE') {
    if (personality === 'SHY') return 1200;
    if (personality === 'GRUMPY') return 800;
    return 900;
  }
  switch (personality) {
    case 'CALM':
      return mood === 'SCARED' ? 800 : mood === 'ANGRY' ? 1000 : 0;
    case 'SHY':
      return mood === 'SCARED' ? 1500 : mood === 'ANGRY' ? 1200 : 0;
    case 'CHEERFUL':
      return mood === 'SCARED' ? 500 : mood === 'ANGRY' ? 700 : 0;
    case 'GRUMPY':
      return mood === 'SCARED' ? 1000 : mood === 'ANGRY' ? 2000 : 0;
  }
  return 0;
}

function setMood(s: SimState, mood: SimMood, duration: number) {
  s.mood = mood;
  s.moodStart = s.now;
  s.moodDurationMs = duration;
  s.face = FACE_OF[mood];
  s.blinking = false;
}

/**
 * One loop iteration, mirroring the order in ArduinoPet.ino loop().
 * `dtMs` is the real time since the previous tick, clamped to MAX_TICK_MS so a
 * long inactive (background) tab cannot fast-forward the simulation.
 */
function tick(prev: SimState, dtMs: number): SimState {
  const dt = Math.min(Math.max(dtMs, 0), MAX_TICK_MS);
  const s: SimState = {
    ...prev,
    now: prev.now + dt,
    pendingLoud: 0,
    pendingTilt: 0,
    log: prev.log,
    // The clap window lasts one tick: the consuming tick still reports the
    // peak in the diagnostics, the next one must not keep a stale value.
    micSpan: prev.pendingLoud > 0 ? prev.micSpan : 0,
  };

  if (!s.isDark && s.ldr < LDR_DARK) s.isDark = true;
  else if (s.isDark && s.ldr > LDR_BRIGHT) s.isDark = false;
  if (s.now >= s.tiltUntil) s.tiltRead = 1;

  if (s.moodDurationMs > 0 && s.now - s.moodStart >= s.moodDurationMs) {
    setMood(s, s.isDark ? 'SLEEP' : 'NORMAL', 0);
  }

  if (s.isDark) {
    if (s.mood !== 'SLEEP' && s.mood !== 'ANGRY' && s.mood !== 'SCARED' && s.mood !== 'SURPRISE') {
      setMood(s, 'SLEEP', 0);
    }
  } else if (s.mood === 'SLEEP') {
    setMood(s, 'SURPRISE', moodDuration(s.personality, 'SURPRISE'));
  }

  if (prev.pendingTilt > 0) {
    setMood(s, 'ANGRY', moodDuration(s.personality, 'ANGRY'));
    s.reactionId = prev.reactionId + 1;
  } else if (prev.pendingLoud > 0 && s.mood !== 'ANGRY') {
    setMood(s, 'SCARED', moodDuration(s.personality, 'SCARED'));
    s.reactionId = prev.reactionId + 1;
  }

  if (
    s.personality === 'CHEERFUL' &&
    !s.isDark &&
    s.mood === 'NORMAL' &&
    s.moodDurationMs === 0 &&
    s.now - s.lastHappy >= 5000
  ) {
    s.lastHappy = s.now;
    setMood(s, 'HAPPY', 600);
  }

  // Face animation: blink in NORMAL, alternate frames in SLEEP and HAPPY.
  if (s.mood === 'NORMAL') {
    if (s.blinking) {
      if (s.now - s.lastBlink >= 160) {
        s.blinking = false;
        s.lastBlink = s.now;
        s.face = 'FACE_NORMAL';
      }
    } else if (s.now - s.lastBlink >= 4000) {
      s.blinking = true;
      s.lastBlink = s.now;
      s.face = 'FACE_BLINK';
    }
  } else {
    s.blinking = false;
    const period = s.mood === 'SLEEP' ? 1000 : s.mood === 'HAPPY' ? 300 : 0;
    if (period > 0 && s.now - s.lastFaceSwap >= period) {
      s.lastFaceSwap = s.now;
      s.faceAlt = !s.faceAlt;
      if (s.mood === 'SLEEP') s.face = s.faceAlt ? 'FACE_SLEEP_ALT' : 'FACE_SLEEP';
      else s.face = s.faceAlt ? 'FACE_HAPPY_ALT' : 'FACE_HAPPY';
    }
  }

  return s;
}

function pad16(text: string): string {
  return text.padEnd(16, ' ').slice(0, 16);
}

function diagnostics(s: SimState): string {
  return [
    '--- Arduino Pet ---',
    `LDR: ${s.ldr} dark=${s.isDark ? 1 : 0}`,
    `MIC: ${s.micSpan} delta=120`,
    `TILT: ${s.tiltRead}`,
    `DHT11: ${s.dhtFail ? 0 : 1} temp=${s.temp} hum=${s.hum}`,
    'LCD: 0x27 found=1',
    `State: ${s.personality} ${s.mood} mute=${s.muted ? 1 : 0}`,
  ].join('\n');
}

const FACES = parseFaces(firmwareSource);

interface AudioRig {
  ctx: AudioContext;
  oscillators: Set<OscillatorNode>;
}

export function PetSimulator() {
  const { lang } = useI18n();
  const t = (key: string, vars?: Record<string, string>) => {
    let v = tSim(lang, key);
    if (vars) {
      for (const [k, val] of Object.entries(vars)) {
        v = v.replace(`{${k}}`, val);
      }
    }
    return v;
  };
  const [state, setState] = useState<SimState>(loadInitialState);
  const audioRef = useRef<AudioRig | null>(null);
  const mutedRef = useRef(state.muted);
  const previousMood = useRef<SimMood | null>(null);
  const previousReaction = useRef(0);
  const lastTickRef = useRef<number | null>(null);
  const [editorMode, setEditorMode] = useState(false);
  const [customFace, setCustomFace] = useState<FaceMask | null>(null);
  const [tryingOn, setTryingOn] = useState(false);

  useEffect(() => {
    mutedRef.current = state.muted;
  }, [state.muted]);

  // Personality and mute survive a tab switch (the simulator unmounts there).
  useEffect(() => {
    try {
      localStorage.setItem(PERSONALITY_KEY, state.personality);
    } catch {
      // Ignore quota / private-mode failures.
    }
  }, [state.personality]);

  useEffect(() => {
    try {
      localStorage.setItem(MUTED_KEY, state.muted ? '1' : '0');
    } catch {
      // Ignore quota / private-mode failures.
    }
  }, [state.muted]);

  // Real elapsed time per step: a throttled background tab must not replay
  // the missed ticks, so dt is measured and clamped inside tick().
  useEffect(() => {
    lastTickRef.current = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const dt = lastTickRef.current === null ? TICK_MS : now - lastTickRef.current;
      lastTickRef.current = now;
      setState((s) => tick(s, dt));
    }, TICK_MS);
    return () => {
      window.clearInterval(id);
      lastTickRef.current = null;
    };
  }, []);

  useEffect(
    () => () => {
      const rig = audioRef.current;
      if (!rig) return;
      for (const osc of rig.oscillators) {
        try {
          osc.stop();
        } catch {
          // already stopped
        }
      }
      rig.oscillators.clear();
      void rig.ctx.close().catch(() => undefined);
      audioRef.current = null;
    },
    []
  );

  const ensureAudio = () => {
    if (audioRef.current) {
      void audioRef.current.ctx.resume().catch(() => undefined);
      return;
    }
    const Ctor =
      window.AudioContext ??
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    try {
      audioRef.current = { ctx: new Ctor(), oscillators: new Set() };
    } catch {
      audioRef.current = null;
    }
  };

  const stopAudio = () => {
    const rig = audioRef.current;
    if (!rig) return;
    for (const osc of rig.oscillators) {
      try {
        osc.stop();
      } catch {
        // already stopped
      }
    }
    rig.oscillators.clear();
  };

  const playMelody = (name: keyof typeof MELODIES) => {
    const rig = audioRef.current;
    if (!rig || mutedRef.current) return;
    const notes = MELODIES[name];
    if (!notes) return;
    // Never stack a new melody on the running one.
    stopAudio();
    let at = rig.ctx.currentTime;
    for (const note of notes) {
      const osc = rig.ctx.createOscillator();
      const gain = rig.ctx.createGain();
      const end = at + note.dur / 1000;
      osc.type = 'square';
      osc.frequency.value = note.freq;
      gain.gain.setValueAtTime(0.05, at);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      osc.connect(gain).connect(rig.ctx.destination);
      osc.start(at);
      osc.stop(end);
      rig.oscillators.add(osc);
      osc.onended = () => rig.oscillators.delete(osc);
      at = end + 0.02;
    }
  };

  // reactionId in the deps: a repeated SCARED (two claps in a row) must sound
  // again even though the mood itself did not change.
  useEffect(() => {
    if (
      previousMood.current !== null &&
      (previousMood.current !== state.mood || previousReaction.current !== state.reactionId)
    ) {
      const melody = MELODY_FOR_MOOD[state.mood];
      if (melody) playMelody(melody);
    }
    previousMood.current = state.mood;
    previousReaction.current = state.reactionId;
  }, [state.mood, state.reactionId]);

  const lightOn = (bright: boolean) => {
    ensureAudio();
    setState((s) => ({ ...s, ldr: bright ? 800 : 120 }));
  };

  const clap = () => {
    ensureAudio();
    setState((s) => ({ ...s, pendingLoud: s.pendingLoud + 1, micSpan: 480 }));
  };

  const tilt = () => {
    ensureAudio();
    setState((s) => ({
      ...s,
      pendingTilt: s.pendingTilt + 1,
      tiltRead: 0,
      tiltUntil: s.now + 300,
    }));
  };

  const choosePersonality = (personality: SimPersonality) => {
    ensureAudio();
    setState((s) => {
      if (s.personality === personality) {
        return { ...s, log: [...s.log, 'Personality unchanged'].slice(-40) };
      }
      return {
        ...s,
        personality,
        log: [...s.log, `Personality: ${PERSONALITY_LABEL[personality]}`].slice(-40),
      };
    });
  };

  const toggleMute = () => {
    ensureAudio();
    setState((s) => {
      const muted = !s.muted;
      if (muted) stopAudio();
      return { ...s, muted, log: [...s.log, `Mute: ${muted ? 'ON' : 'OFF'}`].slice(-40) };
    });
  };

  const setTemperature = (temp: number) => {
    ensureAudio();
    setState((s) => ({ ...s, temp }));
  };

  const setHumidity = (hum: number) => {
    ensureAudio();
    setState((s) => ({ ...s, hum }));
  };

  const toggleDhtFail = () => {
    ensureAudio();
    setState((s) => ({ ...s, dhtFail: !s.dhtFail }));
  };

  const showDiagnostics = () => {
    ensureAudio();
    setState((s) => ({ ...s, log: [...s.log, diagnostics(s)].slice(-40) }));
  };

  const applyCustomFace = (mask: FaceMask) => {
    setCustomFace([...mask]);
    setTryingOn(true);
    setEditorMode(false);
  };

  const backToSimulator = () => {
    setEditorMode(false);
  };

  const resetTryOn = () => {
    setCustomFace(null);
    setTryingOn(false);
  };

  const displayFace: FaceMask = tryingOn && customFace ? customFace : FACES[state.face] ?? FACES.FACE_NORMAL ?? Array(8).fill(0);
  const line1 = pad16(
    state.dhtFail
      ? `--C --% ${PERSONALITY_LABEL[state.personality]}`
      : `${state.temp}C ${state.hum}% ${PERSONALITY_LABEL[state.personality]}`
  );
  const line2 = pad16(`Mood: ${MOOD_LABEL[state.mood]}${state.muted ? '[M]' : ''}`);

  return (
    <div className="simulator">
      {editorMode ? (
        <FaceEditor
          faces={FACES}
          onApplyToPet={applyCustomFace}
          onBackToSimulator={backToSimulator}
        />
      ) : (
        <>
          <div className="sim-mode-switch">
            <button
              type="button"
              className="face-mode-btn"
              onClick={() => setEditorMode(false)}
            >
              {t('title')}
            </button>
            <button
              type="button"
              className="face-mode-btn"
              onClick={() => setEditorMode(true)}
            >
              {t('faceEditor')}
            </button>
            {tryingOn && (
              <div className="face-try-on-badge">{t('tryOnBadge')}</div>
            )}
          </div>
          <div className="sim-hardware">
            <div className="sim-matrix" role="img" aria-label={`Matrix 8×8: ${tryingOn ? 'own face' : state.face}`}>
              {displayFace.map((row, rowIndex) => (
            <div className="led-row" key={rowIndex}>
              {Array.from({ length: 8 }, (_, col) => (
                <span
                  key={col}
                  className={(row >> (7 - col)) & 1 ? 'led on' : 'led'}
                />
              ))}
            </div>
          ))}
        </div>

        <div className="sim-lcd" aria-label="LCD1602A">
          <div className="lcd-line">{line1}</div>
          <div className="lcd-line">{line2}</div>
        </div>

        <div className="sim-state" aria-live="polite">
          <span>{t('stateLight')} {state.ldr}</span>
          <span>{state.isDark ? t('stateDark') : t('stateBright')}</span>
          <span>{t('stateDHT')} {state.dhtFail ? t('stateFail') : t('stateOk')}</span>
          <span>{state.muted ? (lang === 'en' ? 'Mute ON' : 'Mute ВКЛ') : (lang === 'en' ? 'Mute OFF' : 'Mute ВЫКЛ')}</span>
        </div>
      </div>

      <div className="sim-controls">
        <section>
          <h3>{t('lightSection')}</h3>
          <div className="sim-row">
            <button onClick={() => lightOn(true)}>{t('light')}</button>
            <button onClick={() => lightOn(false)}>{t('dark')}</button>
          </div>
          <input
            type="range"
            min={0}
            max={1023}
            value={state.ldr}
            onChange={(event) => {
              ensureAudio();
              setState((s) => ({ ...s, ldr: Number(event.target.value) }));
            }}
            aria-label={t('illumination')}
          />
          <p className="sim-hint">{t('hintHysteresis', { LDR_DARK: String(LDR_DARK), LDR_BRIGHT: String(LDR_BRIGHT) })}</p>
        </section>

        <section>
          <h3>{t('sensorsSection')}</h3>
          <div className="sim-row">
            <button onClick={clap}>{t('clap')}</button>
            <button onClick={tilt}>{t('tilt')}</button>
          </div>
          <label className="sim-field">
            <span>{t('temperature')}: {state.temp} °C</span>
            <input
              type="range"
              min={10}
              max={40}
              value={state.temp}
              onChange={(event) => setTemperature(Number(event.target.value))}
              aria-label={t('temperature')}
            />
          </label>
          <label className="sim-field">
            <span>{t('humidity')}: {state.hum} %</span>
            <input
              type="range"
              min={20}
              max={90}
              value={state.hum}
              onChange={(event) => setHumidity(Number(event.target.value))}
              aria-label={t('humidity')}
            />
          </label>
          <label className="sim-check">
            <input type="checkbox" checked={state.dhtFail} onChange={toggleDhtFail} />
            {t('dhtFail')}
          </label>
        </section>

        <section>
          <h3>{t('serialSection')}</h3>
          <div className="sim-row sim-personality">
            {PERSONALITIES.map((personality) => (
              <button
                key={personality}
                className={state.personality === personality ? 'active' : ''}
                onClick={() => choosePersonality(personality)}
              >
                {personality}
              </button>
            ))}
          </div>
          <div className="sim-row">
            <button
              className={state.muted ? 'active' : ''}
              aria-pressed={state.muted}
              onClick={toggleMute}
            >
              {t('mute')}
            </button>
            <button onClick={showDiagnostics}>{t('diagnostics')}</button>
          </div>
        </section>

        <section className="sim-log-section">
          <h3>{t('serialMonitor')}</h3>
          <pre className="sim-log">{state.log.length > 0 ? state.log.join('\n') : '—'}</pre>
        </section>

        {tryingOn && (
          <button type="button" className="face-btn face-btn-reset" onClick={resetTryOn}>
            {t('resetTryOn')}
          </button>
        )}
      </div>
        </>
      )}
    </div>
  );
}
