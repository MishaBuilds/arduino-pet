// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setFallbackLang } from '../i18n/I18nContext';
import { WebSerialPanel, type SerialPort } from './WebSerialPanel';

type ReadResult = { value: Uint8Array | null; done: boolean };

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createMockPort() {
  let finishRead: ((result: ReadResult) => void) | undefined;
  let failRead: ((reason: Error) => void) | undefined;
  const disconnectListeners = new Set<() => void>();
  const read = vi.fn(() => new Promise<ReadResult>((resolve, reject) => {
    finishRead = resolve;
    failRead = reject;
  }));
  const cancel = vi.fn(async () => {
    finishRead?.({ value: null, done: true });
  });
  const releaseReader = vi.fn();
  const releaseWriter = vi.fn();
  const reader = { read, cancel, releaseLock: releaseReader };
  const writer = { write: vi.fn().mockResolvedValue(undefined), releaseLock: releaseWriter };
  const getWriter = vi.fn(() => writer);
  const getReader = vi.fn(() => reader);
  const open = vi.fn().mockResolvedValue(undefined);
  const close = vi.fn().mockResolvedValue(undefined);
  const addEventListener = vi.fn((_type: 'disconnect', listener: () => void) => {
    disconnectListeners.add(listener);
  });
  const removeEventListener = vi.fn((_type: 'disconnect', listener: () => void) => {
    disconnectListeners.delete(listener);
  });
  const port = {
    readable: { getReader },
    writable: { getWriter },
    open,
    close,
    addEventListener,
    removeEventListener,
  } as unknown as SerialPort;

  return {
    port,
    read,
    cancel,
    releaseReader,
    releaseWriter,
    getWriter,
    getReader,
    open,
    close,
    emit(text: string) {
      finishRead?.({ value: new TextEncoder().encode(text), done: false });
    },
    end() {
      finishRead?.({ value: null, done: true });
    },
    fail(error: Error) {
      failRead?.(error);
    },
    fireDisconnect() {
      for (const listener of disconnectListeners) listener();
    },
  };
}

const renderPanel = () => render(
  <StrictMode>
    <WebSerialPanel />
  </StrictMode>,
);

const connectButton = () => screen.getByRole('button', { name: 'Connect Arduino (9600)' });
const disconnectButton = () => screen.getByRole('button', { name: 'Disconnect' });

let requestPort: ReturnType<typeof vi.fn>;

beforeEach(() => {
  setFallbackLang('en');
  requestPort = vi.fn();
  Object.defineProperty(navigator, 'serial', {
    value: { requestPort },
    configurable: true,
  });
});

afterEach(() => {
  cleanup();
});

describe('WebSerialPanel connection lifecycle', () => {
  it('reads after the StrictMode cleanup and cancels before releasing locks on disconnect', async () => {
    const mock = createMockPort();
    requestPort.mockResolvedValue(mock.port);
    renderPanel();

    fireEvent.click(connectButton());
    expect(await screen.findByRole('button', { name: 'Disconnect' })).toBeInTheDocument();
    expect(mock.open).toHaveBeenCalledWith({ baudRate: 9600 });
    expect(mock.read).toHaveBeenCalledTimes(1);

    await act(async () => mock.emit('READY\n'));
    expect(screen.getByText('READY')).toBeInTheDocument();

    fireEvent.click(disconnectButton());
    expect(await screen.findByRole('button', { name: 'Connect Arduino (9600)' })).toBeInTheDocument();
    expect(mock.cancel).toHaveBeenCalledOnce();
    expect(mock.releaseReader).toHaveBeenCalledOnce();
    expect(mock.releaseWriter).toHaveBeenCalledOnce();
    expect(mock.close).toHaveBeenCalledOnce();
    expect(mock.cancel.mock.invocationCallOrder[0]).toBeLessThan(mock.releaseReader.mock.invocationCallOrder[0]);
    expect(mock.releaseReader.mock.invocationCallOrder[0]).toBeLessThan(mock.close.mock.invocationCallOrder[0]);
  });

  it('restarts reading and clears an incomplete line on reconnect', async () => {
    const first = createMockPort();
    const second = createMockPort();
    requestPort.mockResolvedValueOnce(first.port).mockResolvedValueOnce(second.port);
    renderPanel();

    fireEvent.click(connectButton());
    await screen.findByRole('button', { name: 'Disconnect' });
    await act(async () => first.emit('STALE'));
    fireEvent.click(disconnectButton());
    await screen.findByRole('button', { name: 'Connect Arduino (9600)' });

    fireEvent.click(connectButton());
    await screen.findByRole('button', { name: 'Disconnect' });
    expect(second.read).toHaveBeenCalledTimes(1);
    await act(async () => second.emit('FRESH\n'));
    expect(screen.getByText('FRESH')).toBeInTheDocument();
    expect(screen.queryByText('STALEFRESH')).not.toBeInTheDocument();

    fireEvent.click(disconnectButton());
    await screen.findByRole('button', { name: 'Connect Arduino (9600)' });
  });

  it('closes the opened port when getWriter fails', async () => {
    const mock = createMockPort();
    mock.getWriter.mockImplementation(() => {
      throw new Error('Writer failed');
    });
    requestPort.mockResolvedValue(mock.port);
    renderPanel();

    fireEvent.click(connectButton());

    expect(await screen.findByText('Error: Writer failed')).toBeInTheDocument();
    expect(connectButton()).toBeInTheDocument();
    expect(mock.close).toHaveBeenCalledOnce();
    expect(mock.read).not.toHaveBeenCalled();
  });

  it('reports a read failure, closes the port and returns to the disconnected state', async () => {
    const mock = createMockPort();
    requestPort.mockResolvedValue(mock.port);
    renderPanel();
    fireEvent.click(connectButton());
    await screen.findByRole('button', { name: 'Disconnect' });

    await act(async () => mock.fail(new Error('Cable unplugged')));

    expect(await screen.findByText('Error: Cable unplugged')).toBeInTheDocument();
    expect(connectButton()).toBeInTheDocument();
    expect(mock.releaseReader).toHaveBeenCalledOnce();
    expect(mock.releaseWriter).toHaveBeenCalledOnce();
    expect(mock.close).toHaveBeenCalledOnce();
  });

  it('reports the port disconnect event and cleans up the connection', async () => {
    const mock = createMockPort();
    requestPort.mockResolvedValue(mock.port);
    renderPanel();
    fireEvent.click(connectButton());
    await screen.findByRole('button', { name: 'Disconnect' });

    await act(async () => mock.fireDisconnect());

    expect(await screen.findByText(/Arduino disconnected/)).toBeInTheDocument();
    expect(connectButton()).toBeInTheDocument();
    expect(mock.cancel).toHaveBeenCalledOnce();
    expect(mock.close).toHaveBeenCalledOnce();
  });

  it('releases the writer and closes the port when getReader fails', async () => {
    const mock = createMockPort();
    mock.getReader.mockImplementation(() => {
      throw new Error('Reader failed');
    });
    requestPort.mockResolvedValue(mock.port);
    renderPanel();

    fireEvent.click(connectButton());

    expect(await screen.findByText('Error: Reader failed')).toBeInTheDocument();
    expect(mock.releaseWriter).toHaveBeenCalledOnce();
    expect(mock.close).toHaveBeenCalledOnce();
  });

  it('reports an unexpected end of the stream and releases all resources', async () => {
    const mock = createMockPort();
    requestPort.mockResolvedValue(mock.port);
    renderPanel();
    fireEvent.click(connectButton());
    await screen.findByRole('button', { name: 'Disconnect' });

    await act(async () => mock.end());

    expect(await screen.findByText(/Arduino closed the data stream/)).toBeInTheDocument();
    expect(connectButton()).toBeInTheDocument();
    expect(mock.releaseReader).toHaveBeenCalledOnce();
    expect(mock.releaseWriter).toHaveBeenCalledOnce();
    expect(mock.close).toHaveBeenCalledOnce();
  });

  it('does not open a port returned after unmount', async () => {
    const mock = createMockPort();
    const pendingRequest = createDeferred<SerialPort>();
    requestPort.mockReturnValue(pendingRequest.promise);
    const view = renderPanel();
    fireEvent.click(connectButton());

    view.unmount();
    await act(async () => pendingRequest.resolve(mock.port));

    expect(mock.open).not.toHaveBeenCalled();
    expect(mock.getWriter).not.toHaveBeenCalled();
  });

  it('closes a port whose open completes after unmount without taking locks', async () => {
    const mock = createMockPort();
    const pendingOpen = createDeferred<void>();
    mock.open.mockReturnValue(pendingOpen.promise);
    requestPort.mockResolvedValue(mock.port);
    const view = renderPanel();
    fireEvent.click(connectButton());
    await vi.waitFor(() => expect(mock.open).toHaveBeenCalledOnce());

    view.unmount();
    await act(async () => pendingOpen.resolve());

    expect(mock.close).toHaveBeenCalledOnce();
    expect(mock.getWriter).not.toHaveBeenCalled();
    expect(mock.getReader).not.toHaveBeenCalled();
  });

  it('keeps a new connection alive while the previous disconnect is still pending', async () => {
    const first = createMockPort();
    const second = createMockPort();
    const pendingCancel = createDeferred<void>();
    first.cancel.mockImplementation(async () => {
      first.end();
      await pendingCancel.promise;
    });
    requestPort.mockResolvedValueOnce(first.port).mockResolvedValueOnce(second.port);
    renderPanel();
    fireEvent.click(connectButton());
    await screen.findByRole('button', { name: 'Disconnect' });

    await act(async () => first.fireDisconnect());
    await screen.findByRole('button', { name: 'Connect Arduino (9600)' });
    fireEvent.click(connectButton());
    await screen.findByRole('button', { name: 'Disconnect' });
    await act(async () => pendingCancel.resolve());

    await vi.waitFor(() => expect(first.close).toHaveBeenCalledOnce());
    expect(second.close).not.toHaveBeenCalled();
    expect(disconnectButton()).toBeInTheDocument();

    fireEvent.click(disconnectButton());
    await screen.findByRole('button', { name: 'Connect Arduino (9600)' });
    expect(second.close).toHaveBeenCalledOnce();
  });
});
