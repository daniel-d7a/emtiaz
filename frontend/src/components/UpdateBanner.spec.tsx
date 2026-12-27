import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { UpdateBanner } from './UpdateBanner';
import { LanguageProvider } from '../lib/i18n';
import { createVersionChecker } from '../lib/versionCheck';

describe('UpdateBanner', () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('renders nothing while the app is up to date', () => {
    const checker = createVersionChecker({ currentVersion: 'v1', enabled: false });

    render(
      <LanguageProvider>
        <UpdateBanner checker={checker} />
      </LanguageProvider>,
    );

    expect(screen.queryByTestId('update-banner')).toBeNull();
    checker.stop();
  });

  it('renders a non-dismissible Arabic RTL alert banner when an update is available and triggers reload', () => {
    const checker = createVersionChecker({ currentVersion: 'v1', enabled: false });
    const onReload = vi.fn();

    render(
      <LanguageProvider>
        <UpdateBanner checker={checker} onReload={onReload} />
      </LanguageProvider>,
    );

    act(() => {
      checker.markUpdateAvailable();
    });

    const banner = screen.getByTestId('update-banner');
    expect(banner.getAttribute('role')).toBe('alert');
    expect(banner.getAttribute('aria-live')).toBe('assertive');
    expect(banner.getAttribute('dir')).toBe('rtl');
    expect(banner.textContent).toContain('يتوفر إصدار جديد من المنصة');

    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(1);
    expect(buttons[0].textContent).toContain('تحديث الصفحة');

    fireEvent.click(buttons[0]);
    expect(onReload).toHaveBeenCalledTimes(1);

    checker.stop();
  });

  it('renders English LTR copy when lang is en', () => {
    localStorage.setItem('lang', 'en');
    const checker = createVersionChecker({ currentVersion: 'v1', enabled: false });
    checker.markUpdateAvailable();
    const onReload = vi.fn();

    render(
      <LanguageProvider>
        <UpdateBanner checker={checker} onReload={onReload} />
      </LanguageProvider>,
    );

    const banner = screen.getByTestId('update-banner');
    expect(banner.getAttribute('dir')).toBe('ltr');
    expect(banner.textContent).toContain('A new version of the platform is available');

    fireEvent.click(screen.getByRole('button', { name: 'Refresh page' }));
    expect(onReload).toHaveBeenCalledTimes(1);

    checker.stop();
  });
});
