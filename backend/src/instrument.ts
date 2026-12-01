import * as Sentry from '@sentry/nestjs';
import { config } from './config/env';

const dsn = config.env.SENTRY_DSN;
const isLocalDev = config.sentryEnvironment === 'development' || config.env.NODE_ENV === 'test';

Sentry.init({
  dsn,
  enabled: Boolean(dsn) && !isLocalDev,
  environment: config.sentryEnvironment,
  release: config.env.SENTRY_RELEASE,
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
    databaseQueryData: false,
    stackFrameVariables: false,
  },
  tracesSampleRate: config.sentryTracesSampleRate,
  integrations: [
    Sentry.pinoIntegration({
      log: { levels: ['warn', 'error', 'fatal'] },
      error: { levels: [] },
    }),
  ],
});
