import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { RouteErrorFallback } from './RouteErrorFallback';
import { LanguageProvider } from '../lib/i18n';
import { router } from '../router';

describe('RouteErrorFallback', () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('renders localized Arabic error UI by default without leaking internal stack traces', () => {
    const err = new TypeError("Cannot read properties of undefined (reading 'secretToken')");
    err.stack = 'TypeError: secret\n    at secretFunction (/app/src/secret.ts:42:9)';
    const reset = vi.fn();

    render(
      <LanguageProvider>
        <RouteErrorFallback error={err} reset={reset} />
      </LanguageProvider>,
    );

    const alert = screen.getByRole('alert');
    expect(alert.getAttribute('dir')).toBe('rtl');
    expect(screen.getByText('تعذر عرض هذه الصفحة')).toBeTruthy();
    expect(alert.textContent).not.toContain('secretToken');
    expect(alert.textContent).not.toContain('secretFunction');

    fireEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    expect(reset).toHaveBeenCalledTimes(1);

    const homeLink = screen.getByRole('link', { name: 'العودة للرئيسية' });
    expect(homeLink.getAttribute('href')).toBe('/');
  });

  it('renders localized English error UI and known network message when lang is en', () => {
    localStorage.setItem('lang', 'en');
    const reset = vi.fn();

    render(
      <LanguageProvider>
        <RouteErrorFallback error={new Error('Failed to fetch')} reset={reset} />
      </LanguageProvider>,
    );

    const alert = screen.getByRole('alert');
    expect(alert.getAttribute('dir')).toBe('ltr');
    expect(screen.getByText('Unable to load this page')).toBeTruthy();
    expect(screen.getByText('Could not reach the server. Check your connection and try again.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to Home' })).toBeTruthy();
  });

  it('is wired as the router defaultErrorComponent', () => {
    expect(router.options.defaultErrorComponent).toBe(RouteErrorFallback);
  });
});
