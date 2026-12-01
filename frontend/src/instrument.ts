import * as Sentry from '@sentry/react';

const dsn = import.meta.env.VITE_SENTRY_DSN;
const isProd = import.meta.env.PROD;
const environment = import.meta.env.VITE_SENTRY_ENVIRONMENT ?? import.meta.env.MODE;
const isLocalDev = !isProd || environment === 'development';

Sentry.init({
  dsn,
  enabled: Boolean(dsn) && !isLocalDev,
  environment,
  release: import.meta.env.VITE_SENTRY_RELEASE,
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
    stackFrameVariables: false,
  },
  integrations: [
    Sentry.browserTracingIntegration(),
    Sentry.replayIntegration({ maskAllText: true, blockAllMedia: true }),
  ],
  tracesSampleRate: Number(import.meta.env.VITE_SENTRY_TRACES_SAMPLE_RATE ?? (isProd ? 0.1 : 1)),
  replaysSessionSampleRate: 0,
  replaysOnErrorSampleRate: 0.1,
  tracePropagationTargets: [/^\/api\//, /^https:\/\/api\.emtyazapp\.com/],
});
