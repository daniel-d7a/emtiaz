export const SYNTHETIC_EMAIL_SUFFIX = '@phone.emtyazapp.com';

export function isSyntheticEmail(email: string | null | undefined): boolean {
  return Boolean(email && email.trim().toLowerCase().endsWith(SYNTHETIC_EMAIL_SUFFIX));
}

export function buildSyntheticEmail(phoneNumber: string): string {
  return `${phoneNumber.replace(/\D/g, '')}${SYNTHETIC_EMAIL_SUFFIX}`;
}
