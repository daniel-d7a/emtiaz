import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LanguageProvider } from '../../lib/i18n';
import * as apiModule from '../../lib/api';
import type { StudentLessonView } from '../../../../shared/api';

vi.mock('@tanstack/react-router', () => ({
  useParams: () => ({ groupId: 'g-1', lessonId: 'l-1' }),
  Link: ({ children, ...props }: { children: React.ReactNode; className?: string }) => (
    <a href="#" {...props}>
      {children}
    </a>
  ),
}));

vi.mock('./Group', () => ({
  StudentQuiz: () => null,
}));

vi.mock('./LessonHomeworkCard', () => ({
  LessonHomeworkCard: () => null,
}));

import StudentLesson from './Lesson';

afterEach(cleanup);

function renderWithProviders(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <LanguageProvider>{ui}</LanguageProvider>
    </QueryClientProvider>,
  );
}

describe('StudentLesson in-platform Drive playback', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.open = true;
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.open = false;
    });
  });

  it('renders Google Drive video in sandboxed /preview iframe without allow-popups, with popout blocker and no download/external link', async () => {
    const view: StudentLessonView = {
      title: 'درس قوانين نيوتن',
      content: 'محتوى الدرس',
      completed: false,
      hasQuiz: false,
      attachments: [
        {
          id: 'att-drive-1',
          title: 'تسجيل الحصة — الجزء 1',
          fileType: 'VIDEO',
          mimeType: 'video/mp4',
          url: 'https://drive.google.com/file/d/1AbC_dEf-1234567890XYZ/view?usp=sharing',
          provider: 'GOOGLE_DRIVE',
          externalId: '1AbC_dEf-1234567890XYZ',
          liveSessionId: 'ls-1',
        },
      ],
    };

    vi.spyOn(apiModule, 'api').mockImplementation((path: string) => {
      if (path.includes('/curriculum')) {
        return Promise.resolve({ teacher: { theme: null }, modules: [] });
      }
      return Promise.resolve(view);
    });

    renderWithProviders(<StudentLesson />);

    const materialBtn = await screen.findByRole('button', { name: /تسجيل الحصة — الجزء 1/ });
    fireEvent.click(materialBtn);

    const iframe = (await screen.findByTitle('تسجيل الحصة — الجزء 1')) as HTMLIFrameElement;
    expect(iframe.src).toBe('https://drive.google.com/file/d/1AbC_dEf-1234567890XYZ/preview');

    const sandbox = iframe.getAttribute('sandbox') ?? '';
    expect(sandbox).toContain('allow-scripts');
    expect(sandbox).toContain('allow-same-origin');
    expect(sandbox).toContain('allow-presentation');
    expect(sandbox).not.toContain('allow-popups');
    expect(sandbox).not.toContain('allow-top-navigation');
    expect(iframe.getAttribute('referrerpolicy')).toBe('no-referrer');

    const blocker = screen.getByTestId('drive-popout-blocker');
    expect(blocker.className).toContain('right-0');
    expect(blocker.className).toContain('top-0');
    const leftBlocker = screen.getByTestId('drive-popout-blocker-left');
    expect(leftBlocker.className).toContain('left-0');
    expect(leftBlocker.className).toContain('top-0');

    // External Drive link and Download button must be hidden
    expect(screen.queryByRole('link', { name: /فتح في تبويب جديد|Open in new tab/i })).toBeNull();
    expect(screen.queryByRole('link', { name: /تحميل|Download/i })).toBeNull();
  });

  it('continues rendering Bunny Stream iframe cleanly with external open link', async () => {
    const view: StudentLessonView = {
      title: 'درس الحركة',
      content: null,
      completed: false,
      hasQuiz: false,
      attachments: [
        {
          id: 'att-bunny-1',
          title: 'فيديو الشرح',
          fileType: 'VIDEO',
          mimeType: 'video/mp4',
          url: 'https://iframe.mediadelivery.net/embed/12345/abcdef',
          provider: 'BUNNY_STREAM',
        },
      ],
    };

    vi.spyOn(apiModule, 'api').mockImplementation((path: string) => {
      if (path.includes('/curriculum')) {
        return Promise.resolve({ teacher: { theme: null }, modules: [] });
      }
      return Promise.resolve(view);
    });

    renderWithProviders(<StudentLesson />);

    fireEvent.click(await screen.findByRole('button', { name: /فيديو الشرح/ }));

    const iframe = (await screen.findByTitle('فيديو الشرح')) as HTMLIFrameElement;
    expect(iframe.src).toBe('https://iframe.mediadelivery.net/embed/12345/abcdef');
    expect(screen.queryByTestId('drive-popout-blocker')).toBeNull();
  });

  it('does not fall back to a raw <video> element when a GOOGLE_DRIVE URL fails embed validation', async () => {
    const view: StudentLessonView = {
      title: 'درس اختبار',
      content: null,
      completed: false,
      hasQuiz: false,
      attachments: [
        {
          id: 'att-bad-drive',
          title: 'تسجيل غير صالح',
          fileType: 'VIDEO',
          mimeType: 'video/mp4',
          url: 'https://drive.google.com.evil.com/file/d/1AbC_dEf-1234567890XYZ/preview',
          provider: 'GOOGLE_DRIVE',
          externalId: '1AbC_dEf-1234567890XYZ',
        },
      ],
    };

    vi.spyOn(apiModule, 'api').mockImplementation((path: string) => {
      if (path.includes('/curriculum')) {
        return Promise.resolve({ teacher: { theme: null }, modules: [] });
      }
      return Promise.resolve(view);
    });

    const { container } = renderWithProviders(<StudentLesson />);
    fireEvent.click(await screen.findByRole('button', { name: /تسجيل غير صالح/ }));

    expect(container.querySelector('iframe')).toBeNull();
    expect(container.querySelector('video')).toBeNull();
    const unavailable = screen.getByTestId('drive-video-unavailable');
    expect(unavailable.getAttribute('role')).toBe('alert');
    expect(unavailable.textContent?.trim().length).toBeGreaterThan(0);
  });
});
