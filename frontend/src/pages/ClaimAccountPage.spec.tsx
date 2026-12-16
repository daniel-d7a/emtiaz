import { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ClaimAccountPage from './ClaimAccountPage';
import { ApiError, authApi, onboardingApi } from '../lib/api';
import { LanguageProvider } from '../lib/i18n';

const mockNavigate = vi.fn();
let mockSearch: { token?: string } = {};

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<any>();
  return {
    ...actual,
    Link: (props: any) => (
      <a href={props.to} className={props.className}>
        {props.children}
      </a>
    ),
    useNavigate: () => mockNavigate,
    useSearch: () => mockSearch,
  };
});

describe('ClaimAccountPage', () => {
  let qc: QueryClient;

  beforeEach(() => {
    qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    mockSearch = {};
    mockNavigate.mockReset();
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  const renderPage = (strict = false) => {
    const content = (
      <QueryClientProvider client={qc}>
        <LanguageProvider>
          <ClaimAccountPage />
        </LanguageProvider>
      </QueryClientProvider>
    );
    return render(strict ? <StrictMode>{content}</StrictMode> : content);
  };

  it('shows missing token error in Arabic (default) with login link when token is absent', () => {
    mockSearch = {};
    const claimSpy = vi.spyOn(onboardingApi, 'claimAccount');

    renderPage();

    expect(claimSpy).not.toHaveBeenCalled();
    expect(screen.getByText('رابط التفعيل غير مكتمل')).toBeTruthy();
    const loginLink = screen.getByRole('link', { name: 'الانتقال إلى تسجيل الدخول' });
    expect(loginLink.getAttribute('href')).toBe('/login');
  });

  it('shows missing token error in English when language is en', () => {
    localStorage.setItem('lang', 'en');
    mockSearch = { token: '   ' };

    renderPage();

    expect(screen.getByText('Claim link is incomplete')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to login' })).toBeTruthy();
  });

  it('claims account once under StrictMode, refreshes session, and redirects to /change-password', async () => {
    mockSearch = { token: 'valid-claim-token-123' };

    const claimSpy = vi.spyOn(onboardingApi, 'claimAccount').mockResolvedValue({
      ok: true,
      mustChangePassword: true,
      user: {
        id: 'teacher-1',
        name: 'أ. أحمد',
        role: 'TEACHER',
        email: 'teacher@example.com',
        mustChangePassword: true,
      } as any,
    });
    const sessionSpy = vi.spyOn(authApi, 'session').mockResolvedValue({
      user: {
        id: 'teacher-1',
        name: 'أ. أحمد',
        role: 'TEACHER',
        email: 'teacher@example.com',
        mustChangePassword: true,
      } as any,
      session: { id: 'sess-1', userId: 'teacher-1' } as any,
    });
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');

    renderPage(true);

    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.getByText('جارٍ تفعيل حسابك وتجهيز جلستك...')).toBeTruthy();

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith({ to: '/change-password' });
    });

    expect(claimSpy).toHaveBeenCalledTimes(1);
    expect(claimSpy).toHaveBeenCalledWith('valid-claim-token-123');
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['session'] });
    expect(sessionSpy).toHaveBeenCalled();
  });

  it('shows localized error message and login link when token is expired or already used', async () => {
    mockSearch = { token: 'expired-token' };

    vi.spyOn(onboardingApi, 'claimAccount').mockRejectedValue(
      new ApiError(
        'رابط تفعيل الحساب غير صالح أو منتهي الصلاحية أو تم استخدامه بالفعل',
        401,
      ),
    );

    renderPage();

    await waitFor(() => {
      expect(screen.getByText('تعذر تفعيل الحساب')).toBeTruthy();
    });

    expect(screen.getByRole('alert').textContent).toContain(
      'رابط تفعيل الحساب غير صالح أو منتهي الصلاحية أو تم استخدامه بالفعل',
    );
    const loginLink = screen.getByRole('link', { name: 'الانتقال إلى تسجيل الدخول' });
    expect(loginLink.getAttribute('href')).toBe('/login');
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});
