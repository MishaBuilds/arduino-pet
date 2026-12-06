import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/useI18n';
import { tWebSerial } from '../i18n/ui';

const BAUD_RATE = 9600;
const MAX_LINES = 200;

// Локальная типизация Web Serial API без any.
interface SerialPort {
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
}

export { type SerialPort };

interface Serial {
  requestPort(options?: {}): Promise<SerialPort>;
}

interface NavigatorWithSerial extends Navigator {
  serial?: Serial;
}

function hasSerialSupport(): boolean {
  return (
    'serial' in navigator &&
    typeof (navigator as NavigatorWithSerial).serial?.requestPort === 'function'
  );
}

const quickCommandsEN: { label: string; command: string }[] = [
  { label: '1: CALM', command: '1' },
  { label: '2: SHY', command: '2' },
  { label: '3: CHEERFUL', command: '3' },
  { label: '4: GRUMPY', command: '4' },
  { label: 'm: Mute', command: 'm' },
  { label: 'd: Diagnostics', command: 'd' },
];

const quickCommandsRU: { label: string; command: string }[] = [
  { label: '1: CALM', command: '1' },
  { label: '2: SHY', command: '2' },
  { label: '3: CHEERFUL', command: '3' },
  { label: '4: GRUMPY', command: '4' },
  { label: 'm: Mute', command: 'm' },
  { label: 'd: Диагностика', command: 'd' },
];

export function WebSerialPanel() {
  const { lang } = useI18n();
  const t = (key: string, vars?: Record<string, string>) => {
    let v = tWebSerial(lang, key);
    if (vars) {
      for (const [k, val] of Object.entries(vars)) {
        v = v.replace(`{${k}}`, val);
      }
    }
    return v;
  };
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [lines, setLines] = useState<string[]>([]);
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);

  const portRef = useRef<SerialPort | null>(null);
  const readerRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);
  const writerRef = useRef<WritableStreamDefaultWriter<Uint8Array> | null>(null);
  const decoderRef = useRef(new TextDecoder());
  const bufferRef = useRef('');
  const stopRef = useRef(false);

  const supported = hasSerialSupport();

  useEffect(() => {
    return () => {
      stopRef.current = true;
      if (readerRef.current) {
        try {
          readerRef.current.releaseLock();
        } catch {
          // noop
        }
      }
      if (writerRef.current) {
        try {
          writerRef.current.releaseLock();
        } catch {
          // noop
        }
      }
      if (portRef.current) {
        void portRef.current.close().catch(() => {
          // noop
        });
      }
    };
  }, []);

  const appendLine = useCallback((line: string) => {
    setLines((prev) => {
      const next = [...prev, line];
      return next.slice(-MAX_LINES);
    });
  }, []);

  const connect = async () => {
    if (!hasSerialSupport()) return;
    setConnecting(true);
    setError(null);
    try {
      const port = await (navigator as NavigatorWithSerial).serial!.requestPort();
      await port.open({ baudRate: BAUD_RATE });
      portRef.current = port;
      writerRef.current = port.writable!.getWriter();
      const reader = port.readable!.getReader();
      readerRef.current = reader;
      setConnected(true);
      void readLoop(reader);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setConnecting(false);
    }
  };

  const readLoop = async (reader: ReadableStreamDefaultReader<Uint8Array>) => {
    try {
      while (!stopRef.current) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          bufferRef.current += decoderRef.current.decode(value, { stream: true });
          const parts = bufferRef.current.split('\n');
          bufferRef.current = parts.pop()!;
          for (const part of parts) {
            if (part.trim()) appendLine(part.trim());
          }
        }
      }
    } catch {
      // Port closed or read error; not fatal for the UI.
    }
  };

  const disconnect = async () => {
    stopRef.current = true;
    if (readerRef.current) {
      try {
        readerRef.current.releaseLock();
      } catch {
        // noop
      }
      readerRef.current = null;
    }
    if (writerRef.current) {
      try {
        writerRef.current.releaseLock();
      } catch {
        // noop
      }
      writerRef.current = null;
    }
    if (portRef.current) {
      try {
        await portRef.current.close();
      } catch {
        // noop
      }
      portRef.current = null;
    }
    setConnected(false);
  };

  const sendCommand = async (command: string) => {
    if (!writerRef.current) return;
    const data = new TextEncoder().encode(command + '\n');
    try {
      await writerRef.current.write(data);
      appendLine(`> ${command}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const clearLog = () => setLines([]);

  const quickCommands = lang === 'en' ? quickCommandsEN : quickCommandsRU;

  if (!supported) {
    return (
      <section className="webserial-panel webserial-unsupported">
        <h3>{t('titleUnsupported')}</h3>
        <p>{t('unsupportedBody')}</p>
      </section>
    );
  }

  return (
    <section className="webserial-panel">
      <h3>{t('titleSupported')}</h3>
      {error && <div className="webserial-error">{t('error', { error })}</div>}
      <div className="webserial-toolbar">
        {connected ? (
          <>
            <button
              type="button"
              className="webserial-btn webserial-btn-disconnect"
              onClick={disconnect}
            >
              {t('disconnect')}
            </button>
            <div className="webserial-quick">
              {quickCommands.map((c) => (
                <button
                  key={c.command}
                  type="button"
                  className="webserial-btn webserial-btn-quick"
                  onClick={() => sendCommand(c.command)}
                >
                  {c.label}
                </button>
              ))}
            </div>
            <div className="webserial-send">
              <input
                className="webserial-input"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={t('placeholder')}
                onKeyDown={(e) => e.key === 'Enter' && sendCommand(input)}
              />
              <button
                type="button"
                className="webserial-btn webserial-btn-send"
                onClick={() => sendCommand(input)}
              >
                {t('send')}
              </button>
            </div>
          </>
        ) : (
          <button
            type="button"
            className="webserial-btn webserial-btn-connect"
            disabled={connecting}
            onClick={connect}
          >
            {connecting ? t('connecting') : t('connect')}
          </button>
        )}
        <button type="button" className="webserial-btn webserial-btn-clear" onClick={clearLog}>
          {t('clear')}
        </button>
      </div>
      <div className="webserial-console">
        {lines.map((line, i) => (
          <div key={i} className="webserial-line">{line}</div>
        ))}
        {lines.length === 0 && (
          <div className="webserial-empty">{t('empty')}</div>
        )}
      </div>
    </section>
  );
}
