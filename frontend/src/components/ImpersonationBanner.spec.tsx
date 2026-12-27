import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ImpersonationBanner } from './ImpersonationBanner';
import { LanguageProvider } from '../lib/i18n';
import { authApi } from '../lib/api';
import { sessionQuery } from '../lib/session';
import type { Session } from '../../../shared/api';

const mockNavigate = vi.fn();

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>();
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

const teacherSessionWithoutImpersonation: Session = {
  user: {
    id: 'teacher-1',
    name: 'أ. سارة الحارثي',
    email: 'sara@example.com',
    role: 'TEACHER',
  },
  session: { id: 'sess-normal' },
  impersonation: null,
};

const impersonatedSession: Session = {
  user: {
    id: 'teacher-1',
    name: 'أ. سارة الحارثي',
    email: 'sara@example.com',
    role: 'TEACHER',
  },
  session: {
    id: 'sess-imp',
    impersonatedBy: 'admin-1',
    impersonatorSessionId: 'sess-admin',
  },
  impersonation: {
    adminId: 'admin-1',
    adminName: 'أحمد المشرف',
    adminEmail: 'admin@example.com',
    startedAt: '2026-12-25T10:00:00.000Z',
    expiresAt: '2026-12-25T12:00:00.000Z',
  },
};

const restoredAdminSession: Session = {
  user: {
    id: 'admin-1',
    name: 'أحمد المشرف',
    email: 'admin@example.com',
    role: 'ADMIN',
  },
  session: { id: 'sess-admin' },
  impersonation: null,
};

describe('ImpersonationBanner', () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
    mockNavigate.mockReset();
    vi.restoreAllMocks();
  });

  it('renders nothing when not impersonating', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(sessionQuery.queryKey, teacherSessionWithoutImpersonation);

    render(
      <QueryClientProvider client={qc}>
        <LanguageProvider>
          <ImpersonationBanner />
        </LanguageProvider>
      </QueryClientProvider>,
    );

    expect(screen.queryByTestId('impersonation-banner')).toBeNull();
  });

  it('renders RTL Arabic banner with teacher and admin names when impersonating', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(sessionQuery.queryKey, impersonatedSession);

    render(
      <QueryClientProvider client={qc}>
        <LanguageProvider>
          <ImpersonationBanner />
        </LanguageProvider>
      </QueryClientProvider>,
    );

    const banner = screen.getByTestId('impersonation-banner');
    expect(banner.getAttribute('role')).toBe('region');
    expect(banner.getAttribute('dir')).toBe('rtl');
    expect(banner.textContent).toContain('أ. سارة الحارثي');
    expect(banner.textContent).toContain('أحمد المشرف');
    expect(screen.getByRole('button', { name: 'العودة إلى لوحة الإدارة' })).toBeTruthy();
  });

  it('renders LTR English banner with teacher and admin names when lang is en', () => {
    localStorage.setItem('lang', 'en');
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(sessionQuery.queryKey, impersonatedSession);

    render(
      <QueryClientProvider client={qc}>
        <LanguageProvider>
          <ImpersonationBanner />
        </LanguageProvider>
      </QueryClientProvider>,
    );

    const banner = screen.getByTestId('impersonation-banner');
    expect(banner.getAttribute('dir')).toBe('ltr');
    expect(banner.textContent).toContain('أ. سارة الحارثي');
    expect(banner.textContent).toContain('أحمد المشرف');
    expect(screen.getByRole('button', { name: 'Return to admin' })).toBeTruthy();
  });

  it('stops impersonation, clears cache, refetches session, and navigates to /admin/teachers', async () => {
    const stopSpy = vi.spyOn(authApi, 'stopImpersonation').mockResolvedValue({ ok: true });
    const sessionSpy = vi.spyOn(authApi, 'session').mockResolvedValue(restoredAdminSession);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(sessionQuery.queryKey, impersonatedSession);
    qc.setQueryData(['teacher-courses'], [{ id: 'c1' }]);
    const clearSpy = vi.spyOn(qc, 'clear');

    render(
      <QueryClientProvider client={qc}>
        <LanguageProvider>
          <ImpersonationBanner />
        </LanguageProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'العودة إلى لوحة الإدارة' }));

    await waitFor(() => {
      expect(stopSpy).toHaveBeenCalledTimes(1);
      expect(clearSpy).toHaveBeenCalledTimes(1);
      expect(sessionSpy).toHaveBeenCalledTimes(1);
      expect(mockNavigate).toHaveBeenCalledWith({ to: '/admin/teachers' });
    });

    expect(qc.getQueryData(['teacher-courses'])).toBeUndefined();
    expect(qc.getQueryData(sessionQuery.queryKey)).toEqual(restoredAdminSession);
  });
});
