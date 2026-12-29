import { useEffect, useRef, useSyncExternalStore } from 'react';

const DEFAULT_POLL_INTERVAL_MS = 60_000;
const DEFAULT_FOCUS_THROTTLE_MS = 15_000;
const DEFAULT_MANIFEST_PATH = '/version.json';
const DEFAULT_BEFORE_RELOAD_TIMEOUT_MS = 1_500;
const STYLESHEET_RELOAD_STORAGE_KEY = 'emtiaz:css-reload-href';

const CHUNK_ERROR_PATTERNS = [
  'chunkloaderror',
  'failed to fetch dynamically imported module',
  'importing a module script failed',
  'unable to preload css',
  'error loading dynamically imported module',
];

function extractErrorStrings(error: unknown): string[] {
  const parts: string[] = [];
  if (typeof error === 'string') {
    parts.push(error);
  } else if (error && typeof error === 'object') {
    const record = error as { name?: unknown; message?: unknown; cause?: unknown };
    if (typeof record.name === 'string') parts.push(record.name);
    if (typeof record.message === 'string') parts.push(record.message);
    if (record.cause !== undefined && record.cause !== error) {
      parts.push(...extractErrorStrings(record.cause));
    }
  }
  return parts;
}

export function isChunkLoadError(error: unknown): boolean {
  const haystack = extractErrorStrings(error).join(' ').toLowerCase();
  if (!haystack) return false;
  return CHUNK_ERROR_PATTERNS.some((pattern) => haystack.includes(pattern));
}

export function isAppStylesheetLink(
  target: EventTarget | null,
  origin?: string,
): target is HTMLLinkElement {
  if (!target || typeof target !== 'object') return false;
  const el = target as Partial<HTMLLinkElement>;
  if (el.tagName !== 'LINK') return false;
  const rel = (typeof el.rel === 'string' ? el.rel : el.getAttribute?.('rel') ?? '').toLowerCase();
  if (!rel.split(/\s+/).includes('stylesheet')) return false;
  const rawHref = (typeof el.getAttribute === 'function' ? el.getAttribute('href') : null) || el.href;
  if (!rawHref) return false;

  const baseOrigin = origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  if (!baseOrigin) return false;

  try {
    const parsed = new URL(rawHref, baseOrigin);
    return (
      parsed.origin === baseOrigin &&
      parsed.pathname.startsWith('/assets/') &&
      parsed.pathname.toLowerCase().endsWith('.css')
    );
  } catch {
    return false;
  }
}

export interface StylesheetRecoveryOptions {
  reload?: () => void;
  beforeReload?: () => Promise<void> | void;
  beforeReloadTimeoutMs?: number;
  onFallback?: () => void;
  storage?: (Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>) | null;
  origin?: string;
}

export function installStylesheetRecovery(options: StylesheetRecoveryOptions = {}): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  let handled = false;
  let stopped = false;
  let initialStylesheetsHealthy = false;
  let reloadTriggered = false;
  let beforeReloadTimer: ReturnType<typeof setTimeout> | null = null;
  const beforeReloadTimeoutMs = options.beforeReloadTimeoutMs ?? DEFAULT_BEFORE_RELOAD_TIMEOUT_MS;

  const resolveStorage = (): (Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>) | null => {
    if (options.storage !== undefined) return options.storage;
    try {
      return window.sessionStorage;
    } catch {
      return null;
    }
  };

  const triggerReload = () => {
    if (stopped || reloadTriggered) return;
    reloadTriggered = true;
    if (beforeReloadTimer !== null) {
      clearTimeout(beforeReloadTimer);
      beforeReloadTimer = null;
    }
    if (options.reload) {
      options.reload();
    } else {
      window.location.reload();
    }
  };

  const handleFailedStylesheet = (href: string) => {
    if (handled) return;
    handled = true;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      options.onFallback?.();
      return;
    }

    const storage = resolveStorage();
    if (!storage) {
      options.onFallback?.();
      return;
    }

    try {
      if (storage.getItem(STYLESHEET_RELOAD_STORAGE_KEY) === href) {
        options.onFallback?.();
        return;
      }
      storage.setItem(STYLESHEET_RELOAD_STORAGE_KEY, href);
    } catch {
      options.onFallback?.();
      return;
    }

    if (options.beforeReload) {
      if (beforeReloadTimeoutMs > 0) {
        beforeReloadTimer = setTimeout(triggerReload, beforeReloadTimeoutMs);
      }
      void Promise.resolve()
        .then(() => options.beforeReload?.())
        .catch(() => {})
        .finally(triggerReload);
    } else {
      triggerReload();
    }
  };

  const onResourceError = (event: Event) => {
    if (isAppStylesheetLink(event.target, options.origin)) {
      if (initialStylesheetsHealthy) {
        options.onFallback?.();
        return;
      }
      const href = event.target.getAttribute('href') || event.target.href;
      if (href) handleFailedStylesheet(href);
    }
  };

  const inspectLoadedStylesheets = () => {
    const links = document.querySelectorAll('link[rel]');
    let sawAppStylesheet = false;
    for (const link of links) {
      if (!isAppStylesheetLink(link, options.origin)) continue;
      sawAppStylesheet = true;
      if (link.sheet === null) {
        const href = link.getAttribute('href') || link.href;
        if (href) {
          handleFailedStylesheet(href);
          return;
        }
      }
    }
    if (sawAppStylesheet) {
      initialStylesheetsHealthy = true;
      const storage = resolveStorage();
      try {
        storage?.removeItem?.(STYLESHEET_RELOAD_STORAGE_KEY);
      } catch {
        // Ignore storage cleanup errors in restricted browser environments.
      }
    }
  };

  window.addEventListener('error', onResourceError, true);
  if (document.readyState === 'complete') {
    inspectLoadedStylesheets();
  } else {
    window.addEventListener('load', inspectLoadedStylesheets, { once: true });
  }

  return () => {
    stopped = true;
    if (beforeReloadTimer !== null) {
      clearTimeout(beforeReloadTimer);
      beforeReloadTimer = null;
    }
    window.removeEventListener('error', onResourceError, true);
    window.removeEventListener('load', inspectLoadedStylesheets);
  };
}

export function getCurrentBuildId(): string {
  try {
    return typeof __APP_BUILD_ID__ === 'string' && __APP_BUILD_ID__.trim()
      ? __APP_BUILD_ID__
      : 'dev';
  } catch {
    return 'dev';
  }
}

export interface VersionCheckerOptions {
  currentVersion?: string;
  enabled?: boolean;
  pollIntervalMs?: number;
  focusThrottleMs?: number;
  fetchFn?: typeof fetch;
  manifestPath?: string;
}

export interface VersionChecker {
  getSnapshot: () => boolean;
  subscribe: (listener: () => void) => () => void;
  start: () => void;
  stop: () => void;
  checkNow: () => Promise<boolean>;
  markUpdateAvailable: () => void;
}

export function createVersionChecker(options: VersionCheckerOptions = {}): VersionChecker {
  const currentVersion = (options.currentVersion ?? getCurrentBuildId()).trim();
  const enabled = options.enabled ?? !import.meta.env.DEV;
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  const focusThrottleMs = options.focusThrottleMs ?? DEFAULT_FOCUS_THROTTLE_MS;
  const manifestPath = options.manifestPath ?? DEFAULT_MANIFEST_PATH;
  const resolveFetch = () => options.fetchFn ?? globalThis.fetch;

  let updateAvailable = false;
  let started = false;
  let inFlight = false;
  let lastCheckAt = 0;
  let intervalId: ReturnType<typeof setInterval> | null = null;
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  const stop = () => {
    if (!started) return;
    started = false;
    if (intervalId !== null) {
      clearInterval(intervalId);
      intervalId = null;
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('vite:preloadError', handlePreloadError);
      window.removeEventListener('error', handleWindowError);
      window.removeEventListener('error', handleResourceError, true);
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
    }
  };

  const markUpdateAvailable = () => {
    if (updateAvailable) return;
    updateAvailable = true;
    stop();
    notify();
  };

  const isVisibleAndOnline = (): boolean => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return false;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return false;
    }
    return true;
  };

  const checkNow = async (): Promise<boolean> => {
    if (updateAvailable) return true;
    if (inFlight) return false;
    if (!isVisibleAndOnline()) return false;

    const fetchImpl = resolveFetch();
    if (typeof fetchImpl !== 'function') return false;

    const now = Date.now();
    lastCheckAt = now;
    inFlight = true;
    try {
      const separator = manifestPath.includes('?') ? '&' : '?';
      const res = await fetchImpl(`${manifestPath}${separator}t=${now}`, {
        cache: 'no-store',
      });
      if (!res.ok) return false;
      const body = (await res.json().catch(() => null)) as { version?: unknown } | null;
      const remoteVersion = typeof body?.version === 'string' ? body.version.trim() : '';
      if (currentVersion && remoteVersion && remoteVersion !== currentVersion) {
        markUpdateAvailable();
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      inFlight = false;
    }
  };

  function handleVisibilityOrFocus() {
    if (updateAvailable) return;
    if (!isVisibleAndOnline()) return;
    const now = Date.now();
    if (lastCheckAt > 0 && now - lastCheckAt < focusThrottleMs) return;
    void checkNow();
  }

  function handlePreloadError(event: Event) {
    event.preventDefault();
    markUpdateAvailable();
  }

  function handleWindowError(event: ErrorEvent) {
    if (isChunkLoadError(event.error ?? event.message)) {
      markUpdateAvailable();
    }
  }

  function handleResourceError(event: Event) {
    if (isAppStylesheetLink(event.target)) {
      markUpdateAvailable();
    }
  }

  function handleUnhandledRejection(event: PromiseRejectionEvent) {
    if (isChunkLoadError(event.reason)) {
      markUpdateAvailable();
    }
  }

  const start = () => {
    if (started || updateAvailable || typeof window === 'undefined') return;
    started = true;

    window.addEventListener('vite:preloadError', handlePreloadError);
    window.addEventListener('error', handleWindowError);
    window.addEventListener('error', handleResourceError, true);
    window.addEventListener('unhandledrejection', handleUnhandledRejection);

    if (enabled) {
      intervalId = setInterval(() => {
        if (isVisibleAndOnline()) {
          void checkNow();
        }
      }, pollIntervalMs);

      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', handleVisibilityOrFocus);
      }
      window.addEventListener('focus', handleVisibilityOrFocus);
    }
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const getSnapshot = () => updateAvailable;

  return {
    getSnapshot,
    subscribe,
    start,
    stop,
    checkNow,
    markUpdateAvailable,
  };
}

export const versionChecker = createVersionChecker();

export function markUpdateAvailable(): void {
  versionChecker.markUpdateAvailable();
}

function isVersionChecker(value: unknown): value is VersionChecker {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as VersionChecker).subscribe === 'function' &&
    typeof (value as VersionChecker).getSnapshot === 'function'
  );
}

export function useUpdateAvailable(
  checkerOrOptions?: VersionChecker | VersionCheckerOptions,
): boolean {
  const customCheckerRef = useRef<VersionChecker | null>(null);
  const isExternal = isVersionChecker(checkerOrOptions);

  let checker: VersionChecker;
  if (isExternal) {
    checker = checkerOrOptions;
  } else if (checkerOrOptions) {
    if (!customCheckerRef.current) {
      customCheckerRef.current = createVersionChecker(checkerOrOptions);
    }
    checker = customCheckerRef.current;
  } else {
    checker = versionChecker;
  }

  useEffect(() => {
    checker.start();
    if (!isExternal && checkerOrOptions) {
      return () => checker.stop();
    }
    return undefined;
  }, [checker, isExternal, checkerOrOptions]);

  return useSyncExternalStore(checker.subscribe, checker.getSnapshot, () => false);
}
