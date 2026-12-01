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
import './index.css';

installZodErrorMap();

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
