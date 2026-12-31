import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { LanguageProvider } from '../../lib/i18n';
import * as apiModule from '../../lib/api';
import { ApiError } from '../../lib/apiError';
import { enterDemo, exitDemo } from '../../demo/store';
import type { CertificateDto, PublicCertificateDto, TeacherRoster } from '../../../../shared/api';
import {
  PublicCertificatePage,
  StudentCertificatesPage,
  TeacherCertificatesTab,
} from './index';
// @ts-expect-error worker-seo.js is plain JS without a .d.ts file
import { buildSeoData, isSeoRoutePath } from '../../../worker-seo.js';

let mockRouteCode = 'EMT-ABCD-1234';

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>();
  return {
    ...actual,
    Link: ({
      children,
      to,
      params,
      ...rest
    }: {
      children: ReactNode;
      to: string;
      params?: Record<string, string>;
      [key: string]: unknown;
    }) => {
      const href = params?.code ? to.replace('$code', params.code) : to;
      return (
        <a href={href} {...rest}>
          {children}
        </a>
      );
    },
    useParams: () => ({ code: mockRouteCode }),
  };
});

afterEach(cleanup);

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <LanguageProvider>{ui}</LanguageProvider>
    </QueryClientProvider>,
  );
}

const validPublicCert: PublicCertificateDto = {
  verificationCode: 'EMT-ABCD-1234',
  status: 'valid',
  studentName: 'أحمد الحارثي',
  teacherName: 'أ. سالم السعيدي',
  courseTitle: 'الفيزياء المتقدمة — الصف 12',
  groupName: 'مجموعة التميز المسائية',
  scoreSummary: '96% — ممتاز',
  issuedAt: '2026-12-10T10:00:00.000Z',
  revokedAt: null,
  revokedReason: null,
};

const revokedPublicCert: PublicCertificateDto = {
  ...validPublicCert,
  verificationCode: 'EMT-REVK-9999',
  status: 'revoked',
  revokedAt: '2026-12-12T12:00:00.000Z',
  revokedReason: 'عدم استيفاء الحضور المطلوب',
};

describe('PublicCertificatePage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockRouteCode = 'EMT-ABCD-1234';
  });

  it('renders valid state with logo, patterned layout, teacher attribution, compact QR, date-only, no group name, and no valid pill', async () => {
    vi.spyOn(apiModule.certificatesApi, 'verifyPublic').mockResolvedValue(validPublicCert);
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});

    renderWithProviders(<PublicCertificatePage />);

    expect(await screen.findByText('أحمد الحارثي')).toBeTruthy();
    // Teacher name appears in both the main area and the lower attribution footer
    expect(screen.getAllByText('أ. سالم السعيدي').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('الفيزياء المتقدمة — الصف 12')).toBeTruthy();
    // Group name and student prefix label are removed
    expect(screen.queryByText('مجموعة التميز المسائية')).toBeNull();
    expect(screen.queryByText(/الطالب\s*\/\s*الطالبة/)).toBeNull();
    // Valid pill is removed everywhere
    expect(screen.queryByText('صالحة وموثّقة')).toBeNull();
    // Grade summary is shown when non-empty
    expect(screen.getByTestId('certificate-score-summary')).toBeTruthy();
    expect(screen.getByText('96% — ممتاز')).toBeTruthy();
    // Emtyaz brand logo is rendered
    const logo = screen.getByTestId('certificate-brand-logo');
    expect(logo.getAttribute('src')).toBe('/web-app-manifest-512x512.png');
    // Date is rendered date-only (no time)
    const sheet = screen.getByRole('article');
    expect(sheet.textContent).toContain('2026');
    expect(sheet.textContent).not.toMatch(/\d{1,2}:\d{2}/);
    expect(screen.getAllByText('EMT-ABCD-1234').length).toBeGreaterThanOrEqual(1);

    await waitFor(() => {
      const qrImg = screen.getByAltText(/EMT-ABCD-1234/);
      expect(qrImg.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
      expect(Number(qrImg.getAttribute('width'))).toBeLessThanOrEqual(72);
    });

    fireEvent.click(screen.getByTestId('public-certificate-print-btn'));
    expect(printSpy).toHaveBeenCalledTimes(1);
    printSpy.mockRestore();
  });

  it('renders completion-only certificate with no grade box when scoreSummary is null or blank', async () => {
    vi.spyOn(apiModule.certificatesApi, 'verifyPublic').mockResolvedValue({
      ...validPublicCert,
      scoreSummary: null,
    });

    const { unmount } = renderWithProviders(<PublicCertificatePage />);

    expect(await screen.findByText('أحمد الحارثي')).toBeTruthy();
    expect(screen.queryByTestId('certificate-score-summary')).toBeNull();
    expect(screen.queryByText(/التقدير \/ النتيجة/)).toBeNull();
    expect(screen.queryByText('صالحة وموثّقة')).toBeNull();
    unmount();

    vi.spyOn(apiModule.certificatesApi, 'verifyPublic').mockResolvedValue({
      ...validPublicCert,
      scoreSummary: '   ',
    });

    renderWithProviders(<PublicCertificatePage />);
    expect(await screen.findByText('أحمد الحارثي')).toBeTruthy();
    expect(screen.queryByTestId('certificate-score-summary')).toBeNull();
  });

  it('renders revoked state with red badge and revocation reason', async () => {
    mockRouteCode = 'EMT-REVK-9999';
    vi.spyOn(apiModule.certificatesApi, 'verifyPublic').mockResolvedValue(revokedPublicCert);

    renderWithProviders(<PublicCertificatePage />);

    expect(await screen.findByText('أحمد الحارثي')).toBeTruthy();
    expect(screen.getAllByText('ملغاة').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/عدم استيفاء الحضور المطلوب/).length).toBeGreaterThanOrEqual(1);
  });

  it('renders 404 not-found state when certificate does not exist', async () => {
    mockRouteCode = 'EMT-NONE-0000';
    vi.spyOn(apiModule.certificatesApi, 'verifyPublic').mockRejectedValue(
      new ApiError('Certificate not found', 404),
    );

    renderWithProviders(<PublicCertificatePage />);

    expect(await screen.findByText('الشهادة غير موجودة')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'العودة للرئيسية' })).toBeTruthy();
  });
});

describe('TeacherCertificatesTab', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.open = true;
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.open = false;
    });
  });

  it('supports bulk issuance without 100% completion lock and revoking with optional reason', async () => {
    const existingCert: CertificateDto = {
      id: 'cert-1',
      verificationCode: 'EMT-1111-2222',
      teacherId: 't-1',
      studentId: 's-1',
      groupId: 'g-1',
      courseId: 'c-1',
      studentName: 'خالد البلوشي',
      teacherName: 'أ. سالم السعيدي',
      courseTitle: 'الفيزياء',
      groupName: 'مجموعة أ',
      scoreSummary: '90%',
      status: 'valid',
      issuedAt: '2026-12-10T09:00:00.000Z',
      revokedAt: null,
      revokedReason: null,
      createdAt: '2026-12-10T09:00:00.000Z',
    };

    const roster: TeacherRoster = {
      group: {
        id: 'g-1',
        courseId: 'c-1',
        name: 'مجموعة أ',
        joinCode: 'PHY101',
        days: 'Sun, Tue',
        time: '16:00',
        whatsappMessage: null,
        requiresEntryCode: false,
        unlockAllByDefault: true,
        isActive: true,
        createdAt: '2026-11-01T00:00:00.000Z',
      },
      students: [
        {
          studentId: 's-1',
          name: 'خالد البلوشي',
          phoneNumber: '+96890000001',
          joinedAt: '2026-11-05T00:00:00.000Z',
          completedLessons: 2,
          totalLessons: 10,
          progress: 20,
        },
        {
          studentId: 's-2',
          name: 'مريم الزدجالية',
          phoneNumber: '+96890000002',
          joinedAt: '2026-11-06T00:00:00.000Z',
          completedLessons: 5,
          totalLessons: 10,
          progress: 50,
        },
      ],
    };

    vi.spyOn(apiModule.certificatesApi, 'listGroupCertificates').mockResolvedValue([existingCert]);
    vi.spyOn(apiModule, 'api').mockResolvedValue(roster);

    const issueSpy = vi.spyOn(apiModule.certificatesApi, 'issueCertificates').mockResolvedValue([
      existingCert,
      { ...existingCert, id: 'cert-2', studentId: 's-2', studentName: 'مريم الزدجالية', verificationCode: 'EMT-3333-4444' },
    ]);

    const revokeSpy = vi.spyOn(apiModule.certificatesApi, 'revokeCertificate').mockResolvedValue({
      ...existingCert,
      status: 'revoked',
      revokedAt: '2026-12-15T10:00:00.000Z',
      revokedReason: 'خطأ مطبعي في الاسم',
    });

    renderWithProviders(<TeacherCertificatesTab groupId="g-1" />);

    expect(await screen.findByText('EMT-1111-2222')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'خالد البلوشي' })).toBeTruthy();
    expect(screen.queryByText('صالحة وموثّقة')).toBeNull();

    // Open Issue Certificates dialog and bulk-issue to students at 20% and 50% progress
    fireEvent.click(screen.getByTestId('open-issue-certificates-btn'));

    const checkboxes = await screen.findAllByRole('checkbox');
    expect(checkboxes).toHaveLength(2);
    fireEvent.click(checkboxes[0]!);
    fireEvent.click(checkboxes[1]!);

    const scoreInput = screen.getByLabelText('ملخص التقدير أو النتيجة (اختياري)');
    fireEvent.change(scoreInput, { target: { value: 'ممتاز — 95%' } });

    fireEvent.click(screen.getByTestId('submit-issue-certificates-btn'));

    await waitFor(() => {
      expect(issueSpy).toHaveBeenCalledWith('g-1', {
        studentIds: ['s-1', 's-2'],
        scoreSummary: 'ممتاز — 95%',
      });
    });

    // Revoke existing certificate with optional reason via ConfirmDialog
    fireEvent.click(screen.getByTestId('revoke-certificate-cert-1'));

    const reasonInput = await screen.findByLabelText('سبب الإلغاء (اختياري)');
    fireEvent.change(reasonInput, { target: { value: 'خطأ مطبعي في الاسم' } });

    fireEvent.click(screen.getByRole('button', { name: 'تأكيد الإلغاء' }));

    await waitFor(() => {
      expect(revokeSpy).toHaveBeenCalledWith('cert-1', {
        revokedReason: 'خطأ مطبعي في الاسم',
      });
    });

    // Outside demo mode, public verification link opens in a new tab
    const externalVerifyLink = screen.getByRole('link', { name: 'صفحة التحقق' });
    expect(externalVerifyLink.getAttribute('target')).toBe('_blank');
  });

  it('opens certificate verification link in the same tab during demo mode to keep sessionStorage state', async () => {
    enterDemo('TEACHER');
    try {
      renderWithProviders(<TeacherCertificatesTab groupId="demo-group-1" />);

      const links = await screen.findAllByRole('link', { name: 'صفحة التحقق' });
      expect(links.length).toBeGreaterThanOrEqual(2);
      expect(links[0]!.getAttribute('target')).toBeNull();
      expect(links[0]!.getAttribute('href')).toBe('/c/EMT-DEMO-2026-01');
    } finally {
      exitDemo();
    }
  });
});

describe('StudentCertificatesPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.open = true;
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.open = false;
    });
  });

  it('lists student certificates and renders printable layout with QR code', async () => {
    const myCert: CertificateDto = {
      id: 'cert-s1',
      verificationCode: 'EMT-STUD-5678',
      teacherId: 't-1',
      studentId: 's-1',
      groupId: 'g-1',
      courseId: 'c-1',
      studentName: 'فاطمة المعمرية',
      teacherName: 'أ. نورة الكندية',
      courseTitle: 'الكيمياء العضوية',
      groupName: 'مجموعة الصباح',
      scoreSummary: '98%',
      status: 'valid',
      issuedAt: '2026-12-11T08:00:00.000Z',
      revokedAt: null,
      revokedReason: null,
      createdAt: '2026-12-11T08:00:00.000Z',
    };

    vi.spyOn(apiModule.certificatesApi, 'listMyCertificates').mockResolvedValue([myCert]);
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});

    renderWithProviders(<StudentCertificatesPage />);

    expect(await screen.findByText('الكيمياء العضوية')).toBeTruthy();
    expect(screen.getByText('EMT-STUD-5678')).toBeTruthy();
    expect(screen.queryByText('صالحة وموثّقة')).toBeNull();

    fireEvent.click(screen.getByTestId('print-certificate-cert-s1'));

    expect(await screen.findByText('فاطمة المعمرية')).toBeTruthy();
    expect(screen.queryByText('صالحة وموثّقة')).toBeNull();
    expect(screen.getByTestId('certificate-brand-logo')).toBeTruthy();
    await waitFor(() => {
      const qrImg = screen.getByAltText(/EMT-STUD-5678/);
      expect(qrImg.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
    });

    fireEvent.click(screen.getByTestId('trigger-window-print-btn'));
    expect(printSpy).toHaveBeenCalledTimes(1);
    printSpy.mockRestore();
  });
});

describe('Cloudflare SEO Worker (/c/:code)', () => {
  it('recognizes /c/:code and builds OG image 1200x630 metadata', () => {
    expect(isSeoRoutePath('/c/EMT-ABCD-1234')).toBe(true);

    const seo = buildSeoData('/c/EMT-ABCD-1234', validPublicCert);
    expect(seo).not.toBeNull();
    expect(seo.canonical).toBe('https://emtyazapp.com/c/EMT-ABCD-1234');
    expect(seo.ogImage).toBe('https://emtyazapp.com/api/public/certificates/EMT-ABCD-1234/og.png');
    expect(seo.ogImageWidth).toBe('1200');
    expect(seo.ogImageHeight).toBe('630');
    expect(seo.twitterCard).toBe('summary_large_image');
    expect(seo.title).toContain('أحمد الحارثي');
    expect(seo.description).toContain('EMT-ABCD-1234');
  });
});
