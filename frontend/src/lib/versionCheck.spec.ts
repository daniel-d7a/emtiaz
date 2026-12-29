import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createVersionChecker,
  installStylesheetRecovery,
  isAppStylesheetLink,
  isChunkLoadError,
} from './versionCheck';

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

  it('triggers on same-origin /assets/*.css stylesheet error events and ignores external stylesheets', () => {
    const checker = createVersionChecker({
      currentVersion: 'build-1',
      enabled: false,
    });
    checker.start();

    const externalLink = document.createElement('link');
    externalLink.rel = 'stylesheet';
    externalLink.href = 'https://fonts.googleapis.com/css2?family=Cairo';
    document.head.appendChild(externalLink);
    externalLink.dispatchEvent(new Event('error'));
    expect(checker.getSnapshot()).toBe(false);

    const appLink = document.createElement('link');
    appLink.rel = 'stylesheet';
    appLink.setAttribute('href', '/assets/index-old.css');
    document.head.appendChild(appLink);
    appLink.dispatchEvent(new Event('error'));
    expect(checker.getSnapshot()).toBe(true);

    externalLink.remove();
    appLink.remove();
    checker.stop();
  });
});

describe('isAppStylesheetLink & installStylesheetRecovery', () => {
  afterEach(() => {
    setOnline(true);
    document.head.querySelectorAll('link[data-test-css]').forEach((el) => el.remove());
  });

  it('matches only same-origin /assets/*.css stylesheet links', () => {
    const origin = 'https://emtyazapp.com';

    const appCss = document.createElement('link');
    appCss.rel = 'stylesheet';
    appCss.setAttribute('href', '/assets/index-abc123.css');
    expect(isAppStylesheetLink(appCss, origin)).toBe(true);

    const landingCss = document.createElement('link');
    landingCss.rel = 'stylesheet';
    landingCss.setAttribute('href', '/landing/styles.css');
    expect(isAppStylesheetLink(landingCss, origin)).toBe(false);

    const googleFonts = document.createElement('link');
    googleFonts.rel = 'stylesheet';
    googleFonts.setAttribute('href', 'https://fonts.googleapis.com/css2?family=Cairo');
    expect(isAppStylesheetLink(googleFonts, origin)).toBe(false);

    const preload = document.createElement('link');
    preload.rel = 'modulepreload';
    preload.setAttribute('href', '/assets/index-abc123.js');
    expect(isAppStylesheetLink(preload, origin)).toBe(false);
  });

  it('reloads once on stylesheet error and falls back without looping on a second failure', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    };

    const reload = vi.fn();
    const onFallback = vi.fn();
    const stop1 = installStylesheetRecovery({
      reload,
      onFallback,
      storage,
      origin: window.location.origin,
    });

    const link = document.createElement('link');
    link.dataset.testCss = '1';
    link.rel = 'stylesheet';
    link.setAttribute('href', '/assets/index-stale.css');
    document.head.appendChild(link);

    link.dispatchEvent(new Event('error'));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(onFallback).not.toHaveBeenCalled();
    stop1();

    // Simulate a second page load where the same href still fails: must NOT reload again
    const stop2 = installStylesheetRecovery({
      reload,
      onFallback,
      storage,
      origin: window.location.origin,
    });
    link.dispatchEvent(new Event('error'));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(onFallback).toHaveBeenCalledTimes(1);
    stop2();
  });

  it('detects already-failed /assets/*.css links (sheet === null) after load', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    };

    const link = document.createElement('link');
    link.dataset.testCss = '1';
    link.rel = 'stylesheet';
    link.setAttribute('href', '/assets/index-missing.css');
    Object.defineProperty(link, 'sheet', { configurable: true, value: null });
    document.head.appendChild(link);

    const reload = vi.fn();
    const onFallback = vi.fn();
    const stop = installStylesheetRecovery({
      reload,
      onFallback,
      storage,
      origin: window.location.origin,
    });

    expect(reload).toHaveBeenCalledTimes(1);
    expect(onFallback).not.toHaveBeenCalled();
    stop();
  });

  it('falls back instead of reloading when offline', () => {
    setOnline(false);
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    };
    const reload = vi.fn();
    const onFallback = vi.fn();
    const stop = installStylesheetRecovery({
      reload,
      onFallback,
      storage,
      origin: window.location.origin,
    });

    const link = document.createElement('link');
    link.dataset.testCss = '1';
    link.rel = 'stylesheet';
    link.setAttribute('href', '/assets/index-offline.css');
    document.head.appendChild(link);
    link.dispatchEvent(new Event('error'));

    expect(reload).not.toHaveBeenCalled();
    expect(onFallback).toHaveBeenCalledTimes(1);
    stop();
  });

  it('awaits beforeReload before calling reload and still reloads if beforeReload rejects', async () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    };
    const events: string[] = [];
    let finishCleanup!: () => void;
    const beforeReload = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          events.push('cleanup-start');
          finishCleanup = () => {
            events.push('cleanup-end');
            resolve();
          };
        }),
    );
    const reload = vi.fn(() => {
      events.push('reload');
    });

    const stop = installStylesheetRecovery({
      reload,
      beforeReload,
      storage,
      origin: window.location.origin,
    });

    const link = document.createElement('link');
    link.dataset.testCss = '1';
    link.rel = 'stylesheet';
    link.setAttribute('href', '/assets/index-await.css');
    document.head.appendChild(link);
    link.dispatchEvent(new Event('error'));

    await Promise.resolve();
    expect(beforeReload).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();

    finishCleanup();
    await vi.waitFor(() => {
      expect(reload).toHaveBeenCalledTimes(1);
    });
    expect(events).toEqual(['cleanup-start', 'cleanup-end', 'reload']);
    stop();
    link.remove();

    // Rejection in beforeReload should still proceed to reload via error event
    const reloadOnReject = vi.fn();
    const stop2 = installStylesheetRecovery({
      reload: reloadOnReject,
      beforeReload: () => Promise.reject(new Error('cleanup failed')),
      storage: {
        getItem: () => null,
        setItem: () => {},
      },
      origin: window.location.origin,
    });
    const rejectedLink = document.createElement('link');
    rejectedLink.dataset.testCss = '1';
    rejectedLink.rel = 'stylesheet';
    rejectedLink.setAttribute('href', '/assets/index-reject.css');
    document.head.appendChild(rejectedLink);
    expect(reloadOnReject).not.toHaveBeenCalled();

    rejectedLink.dispatchEvent(new Event('error'));
    await vi.waitFor(() => {
      expect(reloadOnReject).toHaveBeenCalledTimes(1);
    });
    stop2();
  });

  it('triggers reload after timeout if beforeReload hangs and cancels if stopped', async () => {
    vi.useFakeTimers();
    try {
      const reloadOnHang = vi.fn();
      const stop1 = installStylesheetRecovery({
        reload: reloadOnHang,
        beforeReload: () => new Promise<void>(() => {}),
        beforeReloadTimeoutMs: 500,
        storage: {
          getItem: () => null,
          setItem: () => {},
        },
        origin: window.location.origin,
      });

      const link = document.createElement('link');
      link.dataset.testCss = '1';
      link.rel = 'stylesheet';
      link.setAttribute('href', '/assets/index-hang.css');
      document.head.appendChild(link);
      link.dispatchEvent(new Event('error'));

      await vi.advanceTimersByTimeAsync(499);
      expect(reloadOnHang).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      expect(reloadOnHang).toHaveBeenCalledTimes(1);
      stop1();
      link.remove();

      // Calling stop() while beforeReload is pending cancels the reload
      let resolvePending!: () => void;
      const reloadAfterStop = vi.fn();
      const stop2 = installStylesheetRecovery({
        reload: reloadAfterStop,
        beforeReload: () =>
          new Promise<void>((resolve) => {
            resolvePending = resolve;
          }),
        beforeReloadTimeoutMs: 500,
        storage: {
          getItem: () => null,
          setItem: () => {},
        },
        origin: window.location.origin,
      });

      const link2 = document.createElement('link');
      link2.dataset.testCss = '1';
      link2.rel = 'stylesheet';
      link2.setAttribute('href', '/assets/index-stop.css');
      document.head.appendChild(link2);
      link2.dispatchEvent(new Event('error'));

      await Promise.resolve();
      stop2();
      resolvePending();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(reloadAfterStop).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits for window load when document.readyState is loading', () => {
    const originalReadyState = Object.getOwnPropertyDescriptor(document, 'readyState');
    Object.defineProperty(document, 'readyState', {
      configurable: true,
      value: 'loading',
    });

    try {
      const store = new Map<string, string>();
      const storage = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
      };
      const link = document.createElement('link');
      link.dataset.testCss = '1';
      link.rel = 'stylesheet';
      link.setAttribute('href', '/assets/index-loading.css');
      Object.defineProperty(link, 'sheet', { configurable: true, value: null });
      document.head.appendChild(link);

      const reload = vi.fn();
      const stop = installStylesheetRecovery({
        reload,
        storage,
        origin: window.location.origin,
      });

      expect(reload).not.toHaveBeenCalled();
      window.dispatchEvent(new Event('load'));
      expect(reload).toHaveBeenCalledTimes(1);
      stop();
    } finally {
      if (originalReadyState) {
        Object.defineProperty(document, 'readyState', originalReadyState);
      } else {
        Object.defineProperty(document, 'readyState', {
          configurable: true,
          value: 'complete',
        });
      }
    }
  });

  it('clears reload guard on healthy initial CSS and uses fallback for later mid-session CSS errors', () => {
    const store = new Map<string, string>([['emtiaz:css-reload-href', '/assets/index-old.css']]);
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };

    const healthyLink = document.createElement('link');
    healthyLink.dataset.testCss = '1';
    healthyLink.rel = 'stylesheet';
    healthyLink.setAttribute('href', '/assets/index-healthy.css');
    Object.defineProperty(healthyLink, 'sheet', { configurable: true, value: {} });
    document.head.appendChild(healthyLink);

    const reload = vi.fn();
    const onFallback = vi.fn();
    const stop = installStylesheetRecovery({
      reload,
      onFallback,
      storage,
      origin: window.location.origin,
    });

    expect(reload).not.toHaveBeenCalled();
    expect(store.has('emtiaz:css-reload-href')).toBe(false);

    // Mid-session lazy CSS failure should fall back to UpdateBanner instead of hard-reloading
    const lazyLink = document.createElement('link');
    lazyLink.dataset.testCss = '1';
    lazyLink.rel = 'stylesheet';
    lazyLink.setAttribute('href', '/assets/LazyRoute-old.css');
    document.head.appendChild(lazyLink);
    lazyLink.dispatchEvent(new Event('error'));

    expect(reload).not.toHaveBeenCalled();
    expect(onFallback).toHaveBeenCalledTimes(1);
    stop();
  });
});
