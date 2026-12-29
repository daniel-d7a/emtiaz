import './instrument';
import React from 'react';
import ReactDOM from 'react-dom/client';
import * as Sentry from '@sentry/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { queryClient } from './lib/queryClient';
import { router } from './router';
import { LanguageProvider } from './lib/i18n';
import { installZodErrorMap } from './lib/errors';
import { Toaster } from './components/Toaster';
import { installStylesheetRecovery, versionChecker } from './lib/versionCheck';
import './index.css';

function cleanupLegacyServiceWorkers(): Promise<void> {
  const tasks: Promise<unknown>[] = [
    Promise.resolve()
      .then(() => {
        if (!('serviceWorker' in navigator) || !navigator.serviceWorker?.getRegistrations) {
          return undefined;
        }
        return navigator.serviceWorker
          .getRegistrations()
          .then((registrations) => Promise.allSettled(registrations.map((reg) => reg.unregister())));
      })
      .catch(() => {
        // Ignore service worker cleanup failures in restricted browser environments.
      }),
    Promise.resolve()
      .then(() => {
        if (!('caches' in window) || !window.caches?.keys) {
          return undefined;
        }
        return window.caches
          .keys()
          .then((keys) =>
            Promise.allSettled(
              keys
                .filter((key) => key.startsWith('emtiaz-assets-'))
                .map((key) => window.caches.delete(key)),
            ),
          );
      })
      .catch(() => {
        // Ignore cache cleanup failures in restricted browser environments.
      }),
  ];
  return Promise.all(tasks).then(() => undefined);
}

installZodErrorMap();

const legacySwCleanup = import.meta.env.PROD
  ? cleanupLegacyServiceWorkers()
  : Promise.resolve();

installStylesheetRecovery({
  beforeReload: () => legacySwCleanup,
  onFallback: () => versionChecker.markUpdateAvailable(),
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Sentry.ErrorBoundary
      fallback={
        <div dir="rtl" style={{ padding: 24, fontFamily: 'inherit' }}>
          حدث خطأ غير متوقع. أعد تحميل الصفحة.
        </div>
      }
    >
      <QueryClientProvider client={queryClient}>
        <LanguageProvider>
          <RouterProvider router={router} />
          <Toaster />
        </LanguageProvider>
      </QueryClientProvider>
    </Sentry.ErrorBoundary>
  </React.StrictMode>,
);
