import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { AppShell } from './AppShell';
import { LanguageProvider } from '../lib/i18n';
import type { SessionUser } from '../../../shared/api';

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>();
  return {
    ...actual,
    Link: ({ children, to, ...rest }: { children: ReactNode; to: string; [key: string]: unknown }) => (
      <a href={to} {...rest}>{children}</a>
    ),
    useNavigate: () => vi.fn(),
    useRouterState: ({ select }: { select: (s: { location: { pathname: string } }) => unknown }) =>
      select({ location: { pathname: '/student/dashboard' } }),
  };
});

vi.mock('./NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notification-bell" />,
}));

vi.mock('./ReportProblemButton', () => ({
  ReportProblemButton: () => <div data-testid="report-problem" />,
}));

const studentUser: SessionUser = {
  id: 'u1',
  name: 'سالم العماني',
  email: 'salim@example.com',
  emailVerified: true,
  role: 'STUDENT',
  phoneNumber: '+96890000001',
  image: null,
  landingSlug: null,
  mustChangePassword: false,
  permissions: [],
};

describe('AppShell', () => {
  afterEach(cleanup);

  it('closes the user menu on Escape and returns focus to the trigger button', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <LanguageProvider>
          <AppShell user={studentUser}>
            <div>Body</div>
          </AppShell>
        </LanguageProvider>
      </QueryClientProvider>,
    );

    const trigger = screen.getByRole('button', { name: studentUser.name });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: /خروج|Log out/i })).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button', { name: /خروج|Log out/i })).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
