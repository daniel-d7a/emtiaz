/**
 * Validates and normalizes teacher intro video URLs to safe embeddable providers
 * (YouTube, Vimeo, Loom, Bunny Stream). Rejects non-HTTPS or arbitrary hosts.
 */
const ALLOWED_VIDEO_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'www.youtube-nocookie.com',
  'youtube-nocookie.com',
  'vimeo.com',
  'www.vimeo.com',
  'player.vimeo.com',
  'loom.com',
  'www.loom.com',
  'iframe.mediadelivery.net',
]);

export function isSupportedIntroVideoUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  const host = parsed.hostname.toLowerCase();
  return ALLOWED_VIDEO_HOSTS.has(host);
}
