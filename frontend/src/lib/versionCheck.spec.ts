import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createVersionChecker, isChunkLoadError } from './versionCheck';

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: state,
  });
}

function setOnline(online: boolean) {
  Object.defineProperty(navigator, 'onLine', {
    configurable: true,
    value: online,
  });
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('isChunkLoadError', () => {
  it('matches known chunk and dynamic import errors case-insensitively', () => {
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: /assets/a.js'))).toBe(true);
    expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('Unable to preload CSS for /assets/app.css'))).toBe(true);
    expect(isChunkLoadError(new Error('error loading dynamically imported module'))).toBe(true);
    const namedErr = new Error('Loading chunk 42 failed');
    namedErr.name = 'ChunkLoadError';
    expect(isChunkLoadError(namedErr)).toBe(true);
  });

  it('returns false for ordinary errors', () => {
    expect(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'x')"))).toBe(false);
    expect(isChunkLoadError(new Error('Network timeout'))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });
});

describe('createVersionChecker', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setVisibility('visible');
    setOnline(true);
  });

  afterEach(() => {
    vi.useRealTimers();
    setVisibility('visible');
    setOnline(true);
    vi.restoreAllMocks();
  });

  it('detects version mismatch on interval poll and stops polling afterward', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ version: 'build-1', builtAt: '2026-12-25T00:00:00Z' }))
      .mockResolvedValueOnce(jsonResponse({ version: 'build-2', builtAt: '2026-12-25T01:00:00Z' }));

    const listener = vi.fn();
    const checker = createVersionChecker({
      currentVersion: 'build-1',
      enabled: true,
      fetchFn: fetchMock,
    });
    checker.subscribe(listener);
    checker.start();

    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/^\/version\.json\?t=\d+$/);
    expect(fetchMock.mock.calls[0]?.[1]).toEqual({ cache: 'no-store' });
    expect(checker.getSnapshot()).toBe(false);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(checker.getSnapshot()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    // No further polling after mismatch is detected
    await vi.advanceTimersByTimeAsync(180_000);
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    checker.stop();
  });

  it('checks on visibilitychange and focus with a 15s throttle', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ version: 'build-1', builtAt: '2026-12-25T00:00:00Z' }))
      .mockResolvedValueOnce(jsonResponse({ version: 'build-2', builtAt: '2026-12-25T01:00:00Z' }));

    const checker = createVersionChecker({
      currentVersion: 'build-1',
      enabled: true,
      fetchFn: fetchMock,
    });
    checker.start();

    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(checker.getSnapshot()).toBe(false);

    // Within 15s throttle window -> skipped
    await vi.advanceTimersByTimeAsync(10_000);
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // After 15s throttle window -> checks again and detects mismatch
    await vi.advanceTimersByTimeAsync(6_000);
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(checker.getSnapshot()).toBe(true);

    checker.stop();
  });

  it('silently ignores network errors, non-200 responses, and invalid JSON', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(new Response('Server Error', { status: 500 }))
      .mockResolvedValueOnce(new Response('not-json', { status: 200 }))
      .mockResolvedValueOnce(jsonResponse({ version: '' }));

    const checker = createVersionChecker({
      currentVersion: 'build-1',
      enabled: true,
      fetchFn: fetchMock,
    });
    checker.start();

    for (let i = 0; i < 4; i++) {
      await vi.advanceTimersByTimeAsync(60_000);
    }

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(checker.getSnapshot()).toBe(false);

    checker.stop();
  });

  it('skips polling when offline or tab is hidden', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ version: 'build-2', builtAt: '2026-12-25T01:00:00Z' }));

    const checker = createVersionChecker({
      currentVersion: 'build-1',
      enabled: true,
      fetchFn: fetchMock,
    });
    checker.start();

    setOnline(false);
    await vi.advanceTimersByTimeAsync(60_000);
    window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(0);

    setOnline(true);
    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(60_000);
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(0);

    checker.stop();
  });

  it('skips auto-polling when enabled is false', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ version: 'build-2', builtAt: '2026-12-25T01:00:00Z' }));

    const checker = createVersionChecker({
      currentVersion: 'build-1',
      enabled: false,
      fetchFn: fetchMock,
    });
    checker.start();

    await vi.advanceTimersByTimeAsync(180_000);
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(checker.getSnapshot()).toBe(false);

    checker.stop();
  });

  it('triggers immediately on vite:preloadError and prevents default', () => {
    const checker = createVersionChecker({
      currentVersion: 'build-1',
      enabled: false,
    });
    const listener = vi.fn();
    checker.subscribe(listener);
    checker.start();

    const event = new Event('vite:preloadError', { cancelable: true });
    window.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(checker.getSnapshot()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    checker.stop();
  });

  it('triggers immediately on dynamic-import unhandledrejection', () => {
    const checker = createVersionChecker({
      currentVersion: 'build-1',
      enabled: false,
    });
    const listener = vi.fn();
    checker.subscribe(listener);
    checker.start();

    const rejectionEvent = new Event('unhandledrejection') as PromiseRejectionEvent;
    Object.defineProperty(rejectionEvent, 'reason', {
      value: new TypeError('Failed to fetch dynamically imported module: /assets/Teacher-abc.js'),
    });
    window.dispatchEvent(rejectionEvent);

    expect(checker.getSnapshot()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    checker.stop();
  });
});
