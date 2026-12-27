import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NotificationBell } from './NotificationBell';
import { api } from '../lib/api';
import { LanguageProvider } from '../lib/i18n';

vi.mock('../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/api')>();
  return {
    ...actual,
    api: vi.fn(),
  };
});

describe('NotificationBell', () => {
  beforeEach(() => {
    vi.mocked(api).mockReset();
    vi.mocked(api).mockImplementation(async (path: string) => {
      if (path === '/api/notifications/unread-count') return { unread: 2 };
      if (path === '/api/notifications?limit=30') {
        return [
          {
            id: 'n1',
            message: 'New lesson unlocked',
            readAt: null,
            createdAt: '2026-01-01T10:00:00.000Z',
          },
        ];
      }
      return {};
    });
  });

  afterEach(cleanup);

  it('only fetches unread count while closed and fetches full inbox when opened', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <LanguageProvider>
          <NotificationBell />
        </LanguageProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('2')).toBeTruthy();
    });

    expect(vi.mocked(api)).toHaveBeenCalledWith('/api/notifications/unread-count');
    expect(vi.mocked(api)).not.toHaveBeenCalledWith('/api/notifications?limit=30');

    fireEvent.click(screen.getByRole('button'));

    await waitFor(() => {
      expect(screen.getByText('New lesson unlocked')).toBeTruthy();
    });

    expect(vi.mocked(api)).toHaveBeenCalledWith('/api/notifications?limit=30');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /الإشعارات|Notifications/i }));
  });

  it('closes the notification panel when clicking outside', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <LanguageProvider>
          <div>
            <button type="button">Outside area</button>
            <NotificationBell />
          </div>
        </LanguageProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /الإشعارات|Notifications/i }));
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeTruthy();
    });

    fireEvent.mouseDown(screen.getByRole('button', { name: 'Outside area' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
