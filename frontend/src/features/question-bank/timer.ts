export const EXPIRING_SOON_THRESHOLD_MS = 60_000;

export function getRemainingMs(expiresAt: string | Date, nowMs: number = Date.now()): number {
  const target = expiresAt instanceof Date ? expiresAt.getTime() : new Date(expiresAt).getTime();
  if (!Number.isFinite(target)) return 0;
  return Math.max(0, target - nowMs);
}

export function formatCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

export function isExpiringSoon(remainingMs: number): boolean {
  return remainingMs > 0 && remainingMs < EXPIRING_SOON_THRESHOLD_MS;
}

export function isExpired(expiresAt: string | Date, nowMs: number = Date.now()): boolean {
  const target = expiresAt instanceof Date ? expiresAt.getTime() : new Date(expiresAt).getTime();
  if (!Number.isFinite(target)) return false;
  return target <= nowMs;
}
