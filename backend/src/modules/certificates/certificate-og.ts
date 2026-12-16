import { Resvg } from '@resvg/resvg-js';
import type { PublicCertificateDto } from '../../../shared/api';

export const CERTIFICATE_OG_WIDTH = 1200;
export const CERTIFICATE_OG_HEIGHT = 630;

function sanitizeText(input: string, maxLen: number): string {
  const cleaned = input.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

function escapeXml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatIsoDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  return date.toISOString().slice(0, 10);
}

export function renderCertificateOgPng(cert: PublicCertificateDto): Buffer {
  const isRevoked = cert.status === 'revoked';
  const studentName = escapeXml(sanitizeText(cert.studentName, 44));
  const courseTitle = escapeXml(sanitizeText(cert.courseTitle, 56));
  const groupName = escapeXml(sanitizeText(cert.groupName, 36));
  const teacherName = escapeXml(sanitizeText(cert.teacherName, 36));
  const verificationCode = escapeXml(sanitizeText(cert.verificationCode, 32));
  const issuedDate = escapeXml(formatIsoDate(cert.issuedAt));
  const scoreSummary = cert.scoreSummary
    ? escapeXml(sanitizeText(cert.scoreSummary, 32))
    : null;
  const revokedReason =
    isRevoked && cert.revokedReason
      ? escapeXml(sanitizeText(cert.revokedReason, 64))
      : null;

  const statusBg = isRevoked ? '#FEF2F2' : '#ECFDF5';
  const statusBorder = isRevoked ? '#DC2626' : '#059669';
  const statusTextColor = isRevoked ? '#991B1B' : '#065F46';
  const statusLabel = isRevoked ? 'REVOKED' : 'VERIFIED CERTIFICATE';
  const accentColor = isRevoked ? '#991B1B' : '#0F766E';

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${CERTIFICATE_OG_WIDTH}" height="${CERTIFICATE_OG_HEIGHT}" viewBox="0 0 ${CERTIFICATE_OG_WIDTH} ${CERTIFICATE_OG_HEIGHT}">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0F766E"/>
      <stop offset="100%" stop-color="#115E59"/>
    </linearGradient>
    <linearGradient id="goldLine" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#D97706" stop-opacity="0.25"/>
      <stop offset="50%" stop-color="#D97706" stop-opacity="1"/>
      <stop offset="100%" stop-color="#D97706" stop-opacity="0.25"/>
    </linearGradient>
  </defs>

  <!-- Outer frame -->
  <rect width="1200" height="630" fill="url(#bgGrad)"/>

  <!-- Certificate card -->
  <rect x="36" y="36" width="1128" height="558" rx="24" fill="#FAF8F4"/>
  <rect x="52" y="52" width="1096" height="526" rx="16" fill="none" stroke="#D97706" stroke-opacity="0.45" stroke-width="2"/>

  <!-- Top bar: Brand + Verification Status -->
  <rect x="84" y="82" width="232" height="44" rx="22" fill="#0F766E"/>
  <text x="200" y="110" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="18" font-weight="bold" fill="#FFFFFF">EMTYAZ  |  امتياز</text>

  <rect x="826" y="82" width="290" height="44" rx="22" fill="${statusBg}" stroke="${statusBorder}" stroke-width="2"/>
  <text x="971" y="110" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="16" font-weight="bold" fill="${statusTextColor}">${statusLabel}</text>

  <!-- Title -->
  <text x="600" y="182" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="20" font-weight="bold" letter-spacing="3" fill="${accentColor}">CERTIFICATE OF COMPLETION</text>
  <rect x="340" y="198" width="520" height="2" fill="url(#goldLine)"/>

  <!-- Recipient -->
  <text x="600" y="268" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="44" font-weight="bold" fill="#111827">${studentName}</text>

  <!-- Course -->
  <text x="600" y="324" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="28" font-weight="bold" fill="#1F2937">${courseTitle}</text>

  <!-- Group & Teacher -->
  <text x="600" y="370" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="20" fill="#4B5563">${groupName}  •  Instructor: ${teacherName}</text>

  ${
    scoreSummary
      ? `<rect x="460" y="396" width="280" height="38" rx="19" fill="#FFF7ED" stroke="#EA580C" stroke-opacity="0.5" stroke-width="1.5"/>
  <text x="600" y="421" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="17" font-weight="bold" fill="#9A3412">Score: ${scoreSummary}</text>`
      : ''
  }

  ${
    revokedReason
      ? `<text x="600" y="466" text-anchor="middle" font-family="DejaVu Sans, sans-serif" font-size="16" fill="#991B1B">Reason: ${revokedReason}</text>`
      : ''
  }

  <!-- Divider -->
  <line x1="84" y1="494" x2="1116" y2="494" stroke="#E5E7EB" stroke-width="1.5"/>

  <!-- Footer -->
  <text x="84" y="540" font-family="DejaVu Sans, sans-serif" font-size="18" fill="#4B5563">Issued: ${issuedDate}</text>

  <rect x="816" y="512" width="300" height="42" rx="10" fill="#F3F4F6" stroke="#D1D5DB" stroke-width="1"/>
  <text x="966" y="539" text-anchor="middle" font-family="DejaVu Sans Mono, monospace" font-size="19" font-weight="bold" fill="#111827">${verificationCode}</text>
</svg>`;

  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: CERTIFICATE_OG_WIDTH },
    font: {
      loadSystemFonts: true,
      defaultFontFamily: 'DejaVu Sans',
    },
  });
  return Buffer.from(resvg.render().asPng());
}
