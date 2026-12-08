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
  addEventListener(type: 'disconnect', listener: () => void): void;
  removeEventListener(type: 'disconnect', listener: () => void): void;
}

export { type SerialPort };

interface SerialConnection {
  port: SerialPort;
  reader: ReadableStreamDefaultReader<Uint8Array> | null;
  writer: WritableStreamDefaultWriter<Uint8Array> | null;
  readLoop: Promise<void> | null;
  disconnectListener: (() => void) | null;
  closePromise: Promise<void> | null;
  stopped: boolean;
}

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

  const connectionRef = useRef<SerialConnection | null>(null);
  const generationRef = useRef(0);
  const mountedRef = useRef(false);
  const decoderRef = useRef(new TextDecoder());
  const bufferRef = useRef('');
  const stopRef = useRef(false);

  const supported = hasSerialSupport();

  const appendLine = useCallback((line: string) => {
    setLines((prev) => {
      const next = [...prev, line];
      return next.slice(-MAX_LINES);
    });
  }, []);

  function closeResources(connection: SerialConnection): Promise<void> {
    if (connectionRef.current === connection) connectionRef.current = null;
    if (connection.closePromise) return connection.closePromise;

    connection.closePromise = (async () => {
      if (connection.disconnectListener) {
        connection.port.removeEventListener('disconnect', connection.disconnectListener);
        connection.disconnectListener = null;
      }
      try {
        connection.reader?.releaseLock();
      } catch {
        // The reader may already have released its lock after a stream error.
      }
      try {
        connection.writer?.releaseLock();
      } catch {
        // The writer may already have released its lock after a stream error.
      }
      try {
        await connection.port.close();
      } catch {
        // A physically disconnected port may already be closed.
      }
    })();
    return connection.closePromise;
  }

  async function disconnect(connection: SerialConnection | null = connectionRef.current) {
    if (!connection) return;
    const generation = generationRef.current;
    connection.stopped = true;
    if (connectionRef.current === connection) stopRef.current = true;

    if (connection.reader) {
      try {
        await connection.reader.cancel();
      } catch {
        // Cancellation can fail if the cable was already disconnected.
      }
    }
    if (connection.readLoop) await connection.readLoop;
    await closeResources(connection);
    if (mountedRef.current && generation === generationRef.current && !connectionRef.current) {
      setConnected(false);
    }
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
      stopRef.current = true;
      void disconnect();
    };
  }, []);

  const connect = async () => {
    if (!hasSerialSupport()) return;
    const generation = ++generationRef.current;
    stopRef.current = false;
    bufferRef.current = '';
    decoderRef.current = new TextDecoder();
    setConnecting(true);
    setError(null);

    let connection: SerialConnection | null = null;
    try {
      const port = await (navigator as NavigatorWithSerial).serial!.requestPort();
      if (generation !== generationRef.current) return;
      await port.open({ baudRate: BAUD_RATE });
      if (generation !== generationRef.current) {
        try {
          await port.close();
        } catch {
          // The port may already be closed after unmount.
        }
        return;
      }

      connection = {
        port,
        reader: null,
        writer: null,
        readLoop: null,
        disconnectListener: null,
        closePromise: null,
        stopped: false,
      };
      connectionRef.current = connection;
      connection.writer = port.writable!.getWriter();
      connection.reader = port.readable!.getReader();

      const onDisconnect = () => {
        if (connectionRef.current !== connection) return;
        setConnected(false);
        setError(t('deviceDisconnected'));
        void disconnect(connection);
      };
      connection.disconnectListener = onDisconnect;
      port.addEventListener('disconnect', onDisconnect);

      setConnected(true);
      connection.readLoop = readLoop(connection);
    } catch (err) {
      if (generation === generationRef.current) stopRef.current = true;
      if (connection) {
        connection.stopped = true;
        await closeResources(connection);
      }
      if (mountedRef.current && generation === generationRef.current) {
        setConnected(false);
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (mountedRef.current && generation === generationRef.current) setConnecting(false);
    }
  };

  const readLoop = async (connection: SerialConnection) => {
    const reader = connection.reader!;
    let readError: string | null = null;
    try {
      while (!connection.stopped) {
        const { value, done } = await reader.read();
        if (done) {
          if (!connection.stopped) readError = t('streamEnded');
          break;
        }
        if (value) {
          bufferRef.current += decoderRef.current.decode(value, { stream: true });
          const parts = bufferRef.current.split('\n');
          bufferRef.current = parts.pop()!;
          for (const part of parts) {
            if (part.trim()) appendLine(part.trim());
          }
        }
      }
    } catch (err) {
      if (!connection.stopped) readError = err instanceof Error ? err.message : String(err);
    }

    if (readError) {
      connection.stopped = true;
      if (mountedRef.current && connectionRef.current === connection) {
        stopRef.current = true;
        setConnected(false);
        setError(readError);
      }
      await closeResources(connection);
    }
  };

  const sendCommand = async (command: string) => {
    const writer = connectionRef.current?.writer;
    if (!writer) return;
    const data = new TextEncoder().encode(command + '\n');
    try {
      await writer.write(data);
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
              onClick={() => {
                void disconnect();
              }}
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
